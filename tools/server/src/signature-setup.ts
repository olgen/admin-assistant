// Turn a signature the user made in Preview into the stored signature image.
//
// Input: a PDF (a page with the signature on it) or an image (PNG, JPEG, HEIC).
// macOS's own `sips` renders it to a bitmap; the ink (dark pixels on light paper)
// is cut out, cropped with a small margin and written as a transparent PNG in a
// pen-like blue, to the one signature location. Nothing else is read back or
// written, and the image itself is never returned.

import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { PDFDocument } from "@cantoo/pdf-lib";
import { homedir, tmpdir } from "node:os";
import { dirname, extname, join, resolve } from "node:path";
import { crc32, deflateSync } from "node:zlib";
import { STATE_DIR } from "./store.ts";

export const DEFAULT_INK = "#1f3a93"; // document-ink blue
const INPUT_EXTENSIONS = new Set([".pdf", ".png", ".jpg", ".jpeg", ".heic"]);
const MAX_INPUT_BYTES = 50 * 1024 * 1024;
const WORK_WIDTH = 2400; // px the page is rendered at; plenty for a crisp signature

export type SignatureSetupResult = {
  signatureFile: string;
  widthPx: number;
  heightPx: number;
  colour: string;
  replacedPrevious: boolean;
  /** Share of the cropped image covered by ink; tiny values mean a faint or broken signature. */
  inkCoverage: number;
};

export function parseColour(colour: string | undefined): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec((colour ?? DEFAULT_INK).trim());
  if (!m) throw new Error(`Colour must look like #1f3a93, got "${colour}".`);
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Decode the BMP that sips writes (24 or 32 bit, uncompressed or bitfields) to grey values, alpha over white. */
export function bmpToGrey(bmp: Buffer): { width: number; height: number; grey: Uint8Array } {
  if (bmp.toString("latin1", 0, 2) !== "BM") throw new Error("Could not read the rendered image.");
  const offset = bmp.readUInt32LE(10);
  const width = bmp.readInt32LE(18);
  const rawHeight = bmp.readInt32LE(22);
  const bpp = bmp.readUInt16LE(28);
  const compression = bmp.readUInt32LE(30);
  if ((bpp !== 24 && bpp !== 32) || (compression !== 0 && compression !== 3) || width <= 0 || rawHeight === 0) {
    throw new Error("Unsupported image format from the renderer.");
  }
  const height = Math.abs(rawHeight);
  const bottomUp = rawHeight > 0;
  const bytes = bpp / 8;
  const stride = Math.ceil((width * bpp) / 32) * 4;
  if (offset + stride * height > bmp.length) throw new Error("Rendered image is truncated.");
  const grey = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    const row = offset + (bottomUp ? height - 1 - y : y) * stride;
    for (let x = 0; x < width; x++) {
      const p = row + x * bytes;
      let b = bmp[p], g = bmp[p + 1], r = bmp[p + 2];
      if (bytes === 4) {
        const a = bmp[p + 3] / 255; // transparent areas are paper
        r = r * a + 255 * (1 - a);
        g = g * a + 255 * (1 - a);
        b = b * a + 255 * (1 - a);
      }
      grey[y * width + x] = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
    }
  }
  return { width, height, grey };
}

/** Ink strength 0..255 from a grey value: white paper (and faint noise) is 0. */
export function inkStrength(v: number): number {
  return v > 235 ? 0 : Math.min(255, Math.round((255 - v) * 1.15));
}

export function encodePng(width: number, height: number, rgba: Uint8Array): Buffer {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width * 4 + 1)] = 0; // filter: none
    Buffer.from(rgba.buffer, rgba.byteOffset + y * width * 4, width * 4).copy(raw, y * (width * 4 + 1) + 1);
  }
  const chunk = (type: string, data: Buffer) => {
    const head = Buffer.alloc(8);
    head.writeUInt32BE(data.length, 0);
    head.write(type, 4, "latin1");
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])) >>> 0, 0);
    return Buffer.concat([head, data, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

/** Cut the ink out of a grey bitmap: crop with a margin, ink strength as opacity, ink colour. */
export function extractInk(
  width: number,
  height: number,
  grey: Uint8Array,
  rgb: [number, number, number],
): { width: number; height: number; png: Buffer; coverage: number } {
  let x0 = width, y0 = height, x1 = -1, y1 = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (inkStrength(grey[y * width + x]) > 0) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  if (x1 < 0) throw new Error("No signature found: the page looks blank.");
  const margin = Math.round(0.02 * Math.max(width, height));
  x0 = Math.max(0, x0 - margin);
  y0 = Math.max(0, y0 - margin);
  x1 = Math.min(width - 1, x1 + margin);
  y1 = Math.min(height - 1, y1 + margin);
  const w = x1 - x0 + 1, h = y1 - y0 + 1;
  const rgba = new Uint8Array(w * h * 4);
  let sum = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const a = inkStrength(grey[(y0 + y) * width + x0 + x]);
      const o = (y * w + x) * 4;
      rgba[o] = rgb[0];
      rgba[o + 1] = rgb[1];
      rgba[o + 2] = rgb[2];
      rgba[o + 3] = a;
      sum += a;
    }
  }
  return { width: w, height: h, png: encodePng(w, h, rgba), coverage: sum / 255 / (w * h) };
}

export function setUpSignature(inputPath: string, signatureFile: string, colour?: string): SignatureSetupResult {
  const rgb = parseColour(colour);
  const input = resolve(inputPath);
  if (!INPUT_EXTENSIONS.has(extname(input).toLowerCase())) {
    throw new Error("Give the PDF or image (PNG, JPEG, HEIC) with your signature on it.");
  }
  // Never read from the assistant's own private folder (sign-in files, the signature itself).
  if (input === STATE_DIR || input.startsWith(STATE_DIR + "/")) {
    throw new Error("Save the signature page outside the .admin-assistant folder, e.g. on the Desktop or in Downloads.");
  }
  if (!existsSync(input) || !statSync(input).isFile()) throw new Error(`File not found: ${input}`);
  if (statSync(input).size > MAX_INPUT_BYTES) throw new Error("That file is too large for a signature page.");
  if (process.platform !== "darwin") throw new Error("Signature setup uses macOS's built-in image tools and only works on a Mac.");

  const work = mkdtempSync(join(tmpdir(), "aa-signature-"));
  try {
    const bmpPath = join(work, "page.bmp");
    const isPdf = extname(input).toLowerCase() === ".pdf";
    // PDFs are drawn at the requested width, so vector signatures stay sharp; images only shrink.
    const args = ["-s", "format", "bmp", input, "--out", bmpPath];
    if (isPdf) args.unshift("--resampleWidth", String(WORK_WIDTH));
    else args.unshift("--resampleHeightWidthMax", String(WORK_WIDTH));
    try {
      execFileSync("/usr/bin/sips", args, { stdio: "pipe", timeout: 60_000 });
    } catch (err) {
      throw new Error(`macOS could not open that file as a page or image: ${(err as Error).message.split("\n")[0]}`);
    }
    const { width, height, grey } = bmpToGrey(readFileSync(bmpPath));
    const ink = extractInk(width, height, grey, rgb);
    if (ink.coverage < 0.002) throw new Error("The signature is very faint or tiny. Sign larger and darker, then try again.");

    mkdirSync(dirname(signatureFile), { recursive: true, mode: 0o700 });
    const replaced = existsSync(signatureFile);
    if (replaced) renameSync(signatureFile, signatureFile.replace(/\.png$/, ".previous.png"));
    writeFileSync(signatureFile, ink.png, { mode: 0o600 });
    chmodSync(signatureFile, 0o600);
    return {
      signatureFile,
      widthPx: ink.width,
      heightPx: ink.height,
      colour: "#" + rgb.map((v) => v.toString(16).padStart(2, "0")).join(""),
      replacedPrevious: replaced,
      inkCoverage: Math.round(ink.coverage * 10000) / 10000,
    };
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

/**
 * A blank A4 page for the user to sign on in Preview (Preview can't make a blank
 * document itself). Saved to the Desktop under a fresh name and opened in Preview.
 */
export async function prepareSignaturePage(): Promise<{ path: string; opened: boolean }> {
  const pdf = await PDFDocument.create();
  pdf.addPage([595.28, 841.89]);
  const dir = join(homedir(), "Desktop");
  mkdirSync(dir, { recursive: true });
  let path = join(dir, "Signature page.pdf");
  for (let i = 2; existsSync(path); i++) path = join(dir, `Signature page ${i}.pdf`);
  writeFileSync(path, await pdf.save());
  let opened = false;
  if (process.platform === "darwin") {
    try {
      execFileSync("/usr/bin/open", ["-a", "Preview", path], { stdio: "ignore", timeout: 15_000 });
      opened = true;
    } catch {
      /* the user can open it by hand */
    }
  }
  return { path, opened };
}
