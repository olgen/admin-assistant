// Stamp the user's signature image onto a PDF.
//
// The signature is a transparent PNG kept in the assistant's private folder.
// Only this module reads it; the model never gets the image itself, only the
// signed PDF. Every use is recorded in the action log by the caller.

import { PDFDocument } from "@cantoo/pdf-lib";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, extname, join } from "node:path";

const MM_TO_PT = 72 / 25.4;

export type SignRequest = {
  /** PDF to sign. Never modified. */
  inputPath: string;
  /** Where to write the signed copy. Default: "<name>-signed.pdf" next to the input. */
  outputPath?: string;
  /** 1-based page number; default: last page. */
  page?: number;
  /** Left edge of the signature, in mm from the page's left edge. */
  xMm: number;
  /** Position of the signature line, in mm from the page's top edge. The signature sits on it. */
  lineYMm: number;
  /** Width of the signature in mm; height follows the image's proportions. Default 50 mm. */
  widthMm?: number;
};

export type SignResult = {
  outputPath: string;
  page: number;
  pageCount: number;
  boxMm: { x: number; y: number; width: number; height: number };
};

export function defaultSignedPath(inputPath: string): string {
  const ext = extname(inputPath);
  return join(dirname(inputPath), `${basename(inputPath, ext)}-signed${ext || ".pdf"}`);
}

export async function signPdf(signaturePath: string, req: SignRequest): Promise<SignResult> {
  if (!existsSync(signaturePath)) {
    throw new Error(`No signature image set up yet (expected at ${signaturePath}).`);
  }
  if (!existsSync(req.inputPath)) throw new Error(`File not found: ${req.inputPath}`);

  const outputPath = req.outputPath ?? defaultSignedPath(req.inputPath);
  if (outputPath === req.inputPath) throw new Error("The signed copy must not overwrite the original.");
  if (existsSync(outputPath)) throw new Error(`Output already exists: ${outputPath}. Choose another name.`);

  const pdf = await PDFDocument.load(readFileSync(req.inputPath));
  const pageCount = pdf.getPageCount();
  const pageNo = req.page ?? pageCount;
  if (pageNo < 1 || pageNo > pageCount) throw new Error(`Page ${pageNo} doesn't exist; the PDF has ${pageCount}.`);

  const page = pdf.getPage(pageNo - 1);
  const { width: pageW, height: pageH } = page.getSize();
  const image = await pdf.embedPng(readFileSync(signaturePath));

  const widthPt = (req.widthMm ?? 50) * MM_TO_PT;
  const heightPt = widthPt * (image.height / image.width);
  const xPt = req.xMm * MM_TO_PT;
  // The signature's bottom edge sits on the line; the image has a small margin,
  // so the ink ends just above the line, like a real signature.
  const topPt = req.lineYMm * MM_TO_PT - heightPt;
  if (xPt < 0 || topPt < 0 || xPt + widthPt > pageW + 0.5 || topPt + heightPt > pageH + 0.5) {
    throw new Error(
      `Signature on line at ${req.lineYMm} mm, x ${req.xMm} mm, ${(widthPt / MM_TO_PT).toFixed(0)}x${(heightPt / MM_TO_PT).toFixed(0)} mm ` +
        `doesn't fit on the page (${(pageW / MM_TO_PT).toFixed(0)}x${(pageH / MM_TO_PT).toFixed(0)} mm).`,
    );
  }

  // PDF coordinates start at the bottom-left corner.
  page.drawImage(image, { x: xPt, y: pageH - topPt - heightPt, width: widthPt, height: heightPt });
  writeFileSync(outputPath, await pdf.save());

  const r = (n: number) => Math.round(n * 10) / 10;
  return {
    outputPath,
    page: pageNo,
    pageCount,
    boxMm: { x: r(req.xMm), y: r(topPt / MM_TO_PT), width: r(widthPt / MM_TO_PT), height: r(heightPt / MM_TO_PT) },
  };
}
