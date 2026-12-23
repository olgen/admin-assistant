// Write text into a PDF at a position (form fields like "Ort, Datum"), find where
// the printed labels are, and render a page to look at it.
//
// Positions are millimetres from the page's top-left corner, like sign_pdf.
// Reading the text and its positions uses macOS PDFKit (through osascript, no
// extra package); writing uses pdf-lib with the built-in Helvetica. This module
// never touches the signature image.

import { PDFDocument, StandardFonts, rgb } from "@cantoo/pdf-lib";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, extname, join } from "node:path";

const MM_TO_PT = 72 / 25.4;
const r1 = (n: number) => Math.round(n * 10) / 10;

export type TextEntry = {
  /** Text to write. One line. */
  text: string;
  /** Left edge of the text, mm from the page's left edge. */
  xMm: number;
  /** Baseline of the text (the line the letters sit on), mm from the page's top edge. */
  yMm: number;
  /** Font size in pt. Default 10. */
  size?: number;
};

export type FillRequest = {
  inputPath: string;
  /** Default: "<name>-filled.pdf" next to the input. */
  outputPath?: string;
  /** 1-based page number. Default: last page. */
  page?: number;
  entries: TextEntry[];
};

export function defaultFilledPath(inputPath: string): string {
  const ext = extname(inputPath);
  return join(dirname(inputPath), `${basename(inputPath, ext)}-filled${ext || ".pdf"}`);
}

export async function fillText(req: FillRequest) {
  if (!existsSync(req.inputPath)) throw new Error(`File not found: ${req.inputPath}`);
  if (!req.entries.length) throw new Error("No entries to write.");
  const outputPath = req.outputPath ?? defaultFilledPath(req.inputPath);
  if (outputPath === req.inputPath) throw new Error("The filled copy must not overwrite the original.");
  if (existsSync(outputPath)) throw new Error(`Output already exists: ${outputPath}. Choose another name.`);

  const pdf = await PDFDocument.load(readFileSync(req.inputPath));
  const pageCount = pdf.getPageCount();
  const pageNo = req.page ?? pageCount;
  if (pageNo < 1 || pageNo > pageCount) throw new Error(`Page ${pageNo} doesn't exist; the PDF has ${pageCount}.`);
  const page = pdf.getPage(pageNo - 1);
  if (page.getRotation().angle % 360 !== 0) throw new Error("This page is rotated; filling rotated pages is not supported.");
  const { width: pageW, height: pageH } = page.getSize();
  const font = await pdf.embedFont(StandardFonts.Helvetica);

  const placed = req.entries.map((e) => {
    if (/[\r\n\t]/.test(e.text) || !e.text.trim()) throw new Error(`Entry "${e.text}" must be one non-empty line.`);
    // Helvetica here is WinAnsi: umlauts, ß, € work. pdf-lib turns anything else into "?" without a word, so check each character and refuse.
    const bad = [...new Set([...e.text].filter((ch) => { try { return ch !== "?" && font.encodeText(ch).toString() === "<3F>"; } catch { return true; } }))];
    if (bad.length) throw new Error(`The font can't write ${bad.map((c) => `"${c}"`).join(", ")} (in "${e.text}"). Use plain Latin letters.`);
    const size = e.size ?? 10;
    const widthPt = font.widthOfTextAtSize(e.text, size);
    const x = e.xMm * MM_TO_PT;
    const y = pageH - e.yMm * MM_TO_PT;
    if (e.xMm < 0 || e.yMm < 0 || x + widthPt > pageW + 0.5 || y > pageH || y < 0) {
      throw new Error(`"${e.text}" at x ${e.xMm} mm, y ${e.yMm} mm (${r1(widthPt / MM_TO_PT)} mm wide) doesn't fit on the page (${r1(pageW / MM_TO_PT)}x${r1(pageH / MM_TO_PT)} mm).`);
    }
    return { e, size, x, y, widthPt };
  });
  for (const p of placed) page.drawText(p.e.text, { x: p.x, y: p.y, size: p.size, font, color: rgb(0, 0, 0) });
  writeFileSync(outputPath, await pdf.save());
  return {
    outputPath,
    page: pageNo,
    pageCount,
    written: placed.map((p) => ({ text: p.e.text, xMm: r1(p.e.xMm), yMm: r1(p.e.yMm), size: p.size, widthMm: r1(p.widthPt / MM_TO_PT) })),
  };
}

// ---------------------------------------------------------------- reading text

const READ_SCRIPT = `
ObjC.import('PDFKit'); ObjC.import('Foundation');
function run(argv) {
  const doc = $.PDFDocument.alloc.initWithURL($.NSURL.fileURLWithPath(argv[0]));
  if (!doc || doc.isNil()) return JSON.stringify({ error: 'cannot open' });
  const i = parseInt(argv[1]) - 1;
  if (i < 0 || i >= doc.pageCount) return JSON.stringify({ error: 'no such page', pages: doc.pageCount });
  const p = doc.pageAtIndex(i);
  const box = p.boundsForBox(0);
  const out = [];
  if (p.numberOfCharacters > 0) {
    const ls = p.selectionForRange($.NSMakeRange(0, p.numberOfCharacters)).selectionsByLine;
    for (let k = 0; k < ls.count; k++) {
      const l = ls.objectAtIndex(k), b = l.boundsForPage(p);
      out.push([ObjC.unwrap(l.string), b.origin.x, b.origin.x + b.size.width, b.origin.y, b.origin.y + b.size.height]);
    }
  }
  return JSON.stringify({ w: box.size.width, h: box.size.height, pages: doc.pageCount, lines: out });
}`;

export type TextSegment = { text: string; xMm: number; rightMm: number; topMm: number; bottomMm: number };

/** Text on a page with positions in mm from the page's top-left (macOS PDFKit). */
export function pageText(pdfPath: string, page: number) {
  if (!existsSync(pdfPath)) throw new Error(`File not found: ${pdfPath}`);
  const dir = mkdtempSync(join(tmpdir(), "pdf-text-"));
  const script = join(dir, "read.js");
  writeFileSync(script, READ_SCRIPT);
  let raw: string;
  try {
    raw = execFileSync("/usr/bin/osascript", ["-l", "JavaScript", script, pdfPath, String(page)], { encoding: "utf8", timeout: 60_000, stdio: ["ignore", "pipe", "pipe"] });
  } catch (err) {
    throw new Error(`Couldn't read the page's text (needs macOS): ${(err as Error).message}`);
  }
  const d = JSON.parse(raw) as { error?: string; pages?: number; w: number; h: number; lines: [string, number, number, number, number][] };
  if (d.error) throw new Error(d.error === "no such page" ? `Page ${page} doesn't exist; the PDF has ${d.pages}.` : `Couldn't open ${pdfPath}.`);
  const segments: TextSegment[] = d.lines
    .map(([t, x0, x1, y0, y1]) => ({ text: t.trim(), xMm: r1(x0 / MM_TO_PT), rightMm: r1(x1 / MM_TO_PT), topMm: r1((d.h - y1) / MM_TO_PT), bottomMm: r1((d.h - y0) / MM_TO_PT) }))
    .filter((s) => s.text)
    .sort((a, b) => a.topMm - b.topMm || a.xMm - b.xMm);
  return { page, pageCount: d.pages!, pageMm: { width: r1(d.w / MM_TO_PT), height: r1(d.h / MM_TO_PT) }, segments };
}

/** PNG of one page (macOS sips renders only the first page, so cut the page out first). */
export async function pagePng(pdfPath: string, page: number, widthPx = 1000): Promise<Buffer> {
  const src = await PDFDocument.load(readFileSync(pdfPath));
  if (page < 1 || page > src.getPageCount()) throw new Error(`Page ${page} doesn't exist; the PDF has ${src.getPageCount()}.`);
  const one = await PDFDocument.create();
  const [copied] = await one.copyPages(src, [page - 1]);
  one.addPage(copied);
  const dir = mkdtempSync(join(tmpdir(), "pdf-page-"));
  const pdfOut = join(dir, "page.pdf");
  const png = join(dir, "page.png");
  writeFileSync(pdfOut, await one.save());
  execFileSync("/usr/bin/sips", ["-s", "format", "png", "--resampleWidth", String(widthPx), pdfOut, "--out", png], { stdio: "ignore", timeout: 60_000 });
  return readFileSync(png);
}
