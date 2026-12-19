// Letters: a Markdown source file (front matter + body) rendered to a PDF in
// DIN 5008 Form B layout, ready for a window envelope, signing with sign_pdf
// and posting with emailbrief.de.
//
// The layout follows the one Kindergeld.Plus sends through emailbrief.de
// (sender line and address at 50.8 / 56.5 mm, 25 mm left margin, info block at
// 125 mm), rendered with pdfmake and its bundled Roboto font (Apache-2.0).
//
// A letter lives in its matter's folder, e.g.
//   Entities/<entity>/Matters/AOK/Letters/2026-12-19 Widerspruch Beitragsbescheid.md   (source of truth)
//   Entities/<entity>/Matters/AOK/Letters/2026-12-19 Widerspruch Beitragsbescheid.pdf  (rendered)
//   Entities/<entity>/Matters/AOK/Letters/2026-12-19 Widerspruch Beitragsbescheid-signed.pdf
// The source's front matter also records the posting (`post:`), written by the tools.

import PdfPrinter from "pdfmake";
import vfsFonts from "pdfmake/build/vfs_fonts.js";
import type { Content, TDocumentDefinitions } from "pdfmake/interfaces.js";
import { PDFDocument, PDFDict, PDFName, PDFRef } from "@cantoo/pdf-lib";
import { parseDocument } from "yaml";
import { createHash } from "node:crypto";
import { z } from "zod";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, extname, isAbsolute, join, resolve } from "node:path";
import { localDrive, inside } from "./local.ts";
import { FILES_DIR } from "./store.ts";

export const MM = 72 / 25.4;
const mm = (v: number) => v * MM;

// ---- DIN 5008 Form B positions (mm) ----
export const LAYOUT = {
  left: 25,
  right: 20,
  top: 20, // pages 2+
  bottom: 25,
  returnLineY: 50.8, // sender line above the address, inside the window
  addressY: 56.5,
  addressWidth: 80,
  infoX: 125,
  infoY: 50.8,
  subjectY: 98.5, // first page: subject starts here
  signatureGap: 22, // space between closing and typed name; the signature must fit in it
  signatureMaxWidth: 50,
  maxAddressLines: 6,
  maxAddressChars: 45, // about 80 mm at 10 pt
  maxPdfBytes: 15 * 1024 * 1024, // emailbrief.de limit
};

// ---- Source format ----

const attachment = z.union([
  z.string(),
  z.object({ label: z.string(), file: z.string().optional().describe("PDF appended to the letter; relative to the letter's folder.") }),
]);

export const frontMatterSchema = z.object({
  from: z.array(z.string().min(1)).min(2).describe("Sender: name, street, postcode and city (more lines allowed)."),
  to: z.array(z.string().min(1)).min(2).describe("Recipient address lines, at most 6."),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "date must be YYYY-MM-DD"),
  place: z.string().optional(),
  subject: z.string().min(3),
  references: z.record(z.string(), z.union([z.string(), z.number()])).optional(),
  contact: z.array(z.string()).optional().describe("Phone, email: shown in the info block."),
  closing: z.string().optional(),
  signer: z.string().optional().describe("Typed name under the signature. Default: first line of `from`."),
  attachments: z.array(attachment).optional(),
  lang: z.enum(["de", "en"]).optional(),
  foldMarks: z.boolean().optional(),
  post: z.record(z.string(), z.unknown()).optional(),
});
export type FrontMatter = z.infer<typeof frontMatterSchema>;

const LABELS = {
  de: { date: "Datum", page: (i: number, n: number) => `Seite ${i} von ${n}`, attachments: "Anlagen", attachment: "Anlage", closing: "Mit freundlichen Grüßen" },
  en: { date: "Date", page: (i: number, n: number) => `Page ${i} of ${n}`, attachments: "Enclosures", attachment: "Enclosure", closing: "Kind regards" },
};

export type LetterSource = { meta: FrontMatter; body: string; raw: string };

export function splitFrontMatter(raw: string): { yaml: string; body: string } {
  const m = raw.replace(/^\uFEFF/, "").match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!m) throw new Error("The letter must start with a front matter block between '---' lines (from, to, date, subject).");
  return { yaml: m[1], body: m[2] };
}

export function parseLetter(raw: string): LetterSource {
  const { yaml, body } = splitFrontMatter(raw);
  const doc = parseDocument(yaml);
  if (doc.errors.length) throw new Error(`Front matter isn't valid YAML: ${doc.errors[0].message}`);
  const parsed = frontMatterSchema.safeParse(doc.toJS());
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join(".") || "front matter"}: ${i.message}`);
    throw new Error(`Letter front matter: ${issues.join("; ")}`);
  }
  return { meta: parsed.data, body: body.trim(), raw };
}

/** Replace or add one top-level front matter key, keeping the rest of the file as it is. */
export function setFrontMatterKey(raw: string, key: string, value: unknown): string {
  const { yaml, body } = splitFrontMatter(raw);
  const doc = parseDocument(yaml);
  doc.set(key, value);
  return `---\n${doc.toString().trimEnd()}\n---\n${body.startsWith("\n") ? body : "\n" + body}`;
}

/** Fingerprint of the letter's content (front matter without `post`, and body), stored in the PDF. */
export function sourceHash(raw: string): string {
  const { yaml, body } = splitFrontMatter(raw);
  const doc = parseDocument(yaml);
  doc.delete("post");
  return createHash("sha256").update(doc.toString() + "\n---\n" + body.trim()).digest("hex").slice(0, 16);
}
const HASH_PREFIX = "letter-source:";

export function formatDate(iso: string, lang: "de" | "en") {
  const [y, m, d] = iso.split("-");
  return lang === "de" ? `${d}.${m}.${y}` : iso;
}

// ---- Paths ----

export type LetterPaths = { source: string; pdf: string; signedPdf: string; folder: string; inDrive: boolean };

/**
 * A letter path is absolute or relative to the assistant folder ("Entities/<entity>/Matters/AOK/Letters/…md").
 * Relative paths go to the synced Drive folder when there is one, else to the
 * assistant's local files folder (then upload the PDF with drive_upload).
 */
export function letterPaths(path: string): LetterPaths {
  let source: string;
  let inDrive = false;
  if (isAbsolute(path)) source = resolve(path);
  else {
    const ld = localDrive();
    if (ld) {
      source = inside(ld.assistant, path);
      inDrive = true;
    } else source = inside(join(FILES_DIR, "letters"), path);
  }
  const ext = extname(source).toLowerCase();
  if (ext === ".pdf") source = source.replace(/(-signed)?\.pdf$/i, ".md");
  else if (ext !== ".md") throw new Error("A letter path ends in .md (the source) or .pdf.");
  const stem = source.slice(0, -3);
  return { source, pdf: `${stem}.pdf`, signedPdf: `${stem}-signed.pdf`, folder: dirname(source), inDrive };
}

// ---- Markdown body → pdfmake ----

type Inline = string | { text: string; bold?: boolean; italics?: boolean };

export function inlineMarkdown(s: string): Inline[] {
  const out: Inline[] = [];
  const re = /\*\*(.+?)\*\*|__(.+?)__|\*(?!\s)(.+?)\*|(?<![\w])_(?!\s)(.+?)_(?![\w])/g;
  let last = 0;
  for (const m of s.matchAll(re)) {
    if (m.index! > last) out.push(s.slice(last, m.index));
    if (m[1] ?? m[2]) out.push({ text: (m[1] ?? m[2])!, bold: true });
    else out.push({ text: (m[3] ?? m[4])!, italics: true });
    last = m.index! + m[0].length;
  }
  if (last < s.length) out.push(s.slice(last));
  return out;
}

const PARA_GAP = 11 * 1.25;

export function bodyToContent(body: string): Content[] {
  const blocks = body.replace(/\r\n/g, "\n").split(/\n\s*\n/).map((b) => b.replace(/\s+$/, "")).filter((b) => b.trim());
  return blocks.map((block): Content => {
    const lines = block.split("\n");
    if (lines.every((l) => /^\s*[-*•]\s+/.test(l))) {
      return { ul: lines.map((l) => ({ text: inlineMarkdown(l.replace(/^\s*[-*•]\s+/, "")) })), margin: [0, 0, 0, PARA_GAP] } as Content;
    }
    if (lines.every((l) => /^\s*\d+[.)]\s+/.test(l))) {
      return { ol: lines.map((l) => ({ text: inlineMarkdown(l.replace(/^\s*\d+[.)]\s+/, "")) })), margin: [0, 0, 0, PARA_GAP] } as Content;
    }
    if (lines.length === 1 && /^#{1,6}\s+/.test(lines[0])) {
      return { text: inlineMarkdown(lines[0].replace(/^#{1,6}\s+/, "")), bold: true, margin: [0, 0, 0, PARA_GAP / 2] } as Content;
    }
    // Single line breaks inside a paragraph are kept (addresses, lists of items).
    return { text: inlineMarkdown(lines.join("\n")), margin: [0, 0, 0, PARA_GAP] } as Content;
  });
}

// ---- Rendering ----

let printer: PdfPrinter | undefined;
function getPrinter() {
  if (printer) return printer;
  const v = vfsFonts as unknown as Record<string, unknown>;
  const files = ((v.pdfMake as { vfs?: unknown })?.vfs ?? v.vfs ?? v) as Record<string, string>;
  const f = (k: string) => Buffer.from(files[k], "base64");
  printer = new PdfPrinter({
    Roboto: { normal: f("Roboto-Regular.ttf"), bold: f("Roboto-Medium.ttf"), italics: f("Roboto-Italic.ttf"), bolditalics: f("Roboto-MediumItalic.ttf") },
  });
  return printer;
}

export type SignaturePosition = { page: number; xMm: number; lineYMm: number; widthMm: number };

export type RenderResult = {
  pdf: Buffer;
  letterPages: number;
  totalPages: number;
  signature: SignaturePosition;
  appended: { label: string; file: string; pages: number }[];
};

function attachmentList(meta: FrontMatter) {
  return (meta.attachments ?? []).map((a) => (typeof a === "string" ? { label: a, file: undefined } : a));
}

/** Width/height of a PNG (from its header), or undefined. Only the size is read, never the image. */
export function pngAspect(path: string | undefined): number | undefined {
  if (!path || !existsSync(path)) return undefined;
  const head = readFileSync(path).subarray(0, 24);
  if (head.toString("latin1", 12, 16) !== "IHDR") return undefined;
  const w = head.readUInt32BE(16);
  const h = head.readUInt32BE(20);
  return w > 0 && h > 0 ? w / h : undefined;
}

/** Signature width so that the image fits between closing and name. */
export function signatureWidthMm(aspect: number | undefined): number {
  const maxHeight = LAYOUT.signatureGap - 2;
  const w = aspect ? maxHeight * aspect : 45;
  return Math.round(Math.min(LAYOUT.signatureMaxWidth, w) * 10) / 10;
}

export async function renderLetter(src: LetterSource, folder: string, signatureAspect?: number): Promise<RenderResult> {
  const { meta } = src;
  const lang = meta.lang ?? "de";
  const L = LABELS[lang];
  const signer = meta.signer ?? meta.from[0];
  const attachments = attachmentList(meta);

  const infoLines: Content[] = [];
  for (const [k, v] of Object.entries(meta.references ?? {})) infoLines.push({ text: [{ text: `${k}: `, color: "#444" }, String(v)] });
  for (const c of meta.contact ?? []) infoLines.push({ text: c });
  if (infoLines.length) infoLines.push({ text: " " });
  infoLines.push({ text: [{ text: `${L.date}: `, color: "#444" }, formatDate(meta.date, lang)] });

  const firstPageTop = mm(LAYOUT.subjectY - LAYOUT.top);
  const content: Content[] = [
    { text: meta.from.join(" - "), fontSize: 7, absolutePosition: { x: mm(LAYOUT.left), y: mm(LAYOUT.returnLineY) } } as Content,
    { text: meta.to.join("\n"), fontSize: 10, lineHeight: 1.15, absolutePosition: { x: mm(LAYOUT.left), y: mm(LAYOUT.addressY) } } as Content,
    { stack: infoLines, fontSize: 9.5, lineHeight: 1.2, absolutePosition: { x: mm(LAYOUT.infoX), y: mm(LAYOUT.infoY) } } as Content,
    // Spacer: on page 1 the subject starts at the DIN position, later pages use the normal top margin.
    { text: "", margin: [0, firstPageTop, 0, 0] } as Content,
    { text: meta.subject, bold: true, margin: [0, 0, 0, mm(8)] } as Content,
    ...bodyToContent(src.body),
    { text: meta.closing ?? L.closing, id: "closing", margin: [0, 2, 0, 0] } as Content,
    { text: signer, id: "signer", margin: [0, mm(LAYOUT.signatureGap), 0, 0] } as Content,
  ];
  if (meta.place) {
    // "Berlin, 19.12.2026" is already in the info block as the date; place is optional text under the name.
    content.push({ text: `${meta.place}, ${formatDate(meta.date, lang)}`, fontSize: 9.5, color: "#444" } as Content);
  }
  if (attachments.length) {
    content.push({
      stack: [{ text: attachments.length > 1 ? L.attachments : L.attachment, bold: true }, ...attachments.map((a) => ({ text: a.label }))],
      margin: [0, mm(8), 0, 0],
    } as Content);
  }

  const pos: Record<string, { page: number; top: number }> = {};
  const doc: TDocumentDefinitions = {
    pageSize: "A4",
    pageMargins: [mm(LAYOUT.left), mm(LAYOUT.top), mm(LAYOUT.right), mm(LAYOUT.bottom)],
    defaultStyle: { font: "Roboto", fontSize: 11, lineHeight: 1.2 },
    info: { title: meta.subject, author: meta.from[0], creator: "admin-assistant", keywords: HASH_PREFIX + sourceHash(src.raw) },
    content,
    footer: (page: number, count: number) =>
      count > 1 ? ({ text: L.page(page, count), alignment: "right", fontSize: 8.5, color: "#444", margin: [mm(LAYOUT.left), mm(8), mm(LAYOUT.right), 0] } as Content) : null,
    background: (page: number) =>
      meta.foldMarks && page === 1
        ? ({
            canvas: [
              { type: "line", x1: mm(4), y1: mm(105), x2: mm(9), y2: mm(105), lineWidth: 0.4, lineColor: "#888" },
              { type: "line", x1: mm(4), y1: mm(148.5), x2: mm(11), y2: mm(148.5), lineWidth: 0.4, lineColor: "#888" },
              { type: "line", x1: mm(4), y1: mm(210), x2: mm(9), y2: mm(210), lineWidth: 0.4, lineColor: "#888" },
            ],
          } as Content)
        : (null as unknown as Content),
    // Keep closing, signature space and name on one page; remember where the name is.
    pageBreakBefore: (node: unknown, _following: unknown, nextPage: unknown) => {
      const n = node as unknown as { id?: string; startPosition: { pageNumber: number; top: number } };
      if (n.id) pos[n.id] = { page: n.startPosition.pageNumber, top: n.startPosition.top };
      if (n.id === "closing") return (nextPage as unknown as { id?: string }[]).some((x) => x.id === "signer");
      return false;
    },
  };

  const pdfDoc = getPrinter().createPdfKitDocument(doc);
  const chunks: Buffer[] = [];
  const done = new Promise<Buffer>((res, rej) => {
    pdfDoc.on("data", (c: Buffer) => chunks.push(c));
    pdfDoc.on("end", () => res(Buffer.concat(chunks)));
    pdfDoc.on("error", rej);
  });
  pdfDoc.end();
  let pdf = await done;

  // Append attachment PDFs.
  const letter = await PDFDocument.load(pdf);
  const letterPages = letter.getPageCount();
  const appended: RenderResult["appended"] = [];
  for (const a of attachments) {
    if (!a.file) continue;
    const file = isAbsolute(a.file) ? a.file : resolve(folder, a.file);
    if (!existsSync(file)) throw new Error(`Attachment not found: ${a.file} (looked at ${file}).`);
    if (extname(file).toLowerCase() !== ".pdf") throw new Error(`Attachments must be PDFs: ${a.file}.`);
    const att = await PDFDocument.load(readFileSync(file), { ignoreEncryption: true });
    const pages = await letter.copyPages(att, att.getPageIndices());
    for (const p of pages) letter.addPage(p);
    appended.push({ label: a.label, file, pages: pages.length });
  }
  if (appended.length) pdf = Buffer.from(await letter.save());

  const s = pos.signer;
  if (!s) throw new Error("Internal: signature position not found.");
  const r1 = (n: number) => Math.round(n * 10) / 10;
  return {
    pdf,
    letterPages,
    totalPages: letterPages + appended.reduce((n, a) => n + a.pages, 0),
    // The signature sits on a line just above the typed name.
    signature: { page: s.page, xMm: LAYOUT.left, lineYMm: r1(s.top / MM - 0.5), widthMm: signatureWidthMm(signatureAspect) },
    appended,
  };
}

// ---- Checks ----

export type Finding = { level: "error" | "warning"; check: string; message: string };

/** Checks on the source: addresses, date, subject, body, attachments. */
export function checkSource(src: LetterSource, folder: string, today = new Date()): Finding[] {
  const f: Finding[] = [];
  const err = (check: string, message: string) => f.push({ level: "error", check, message });
  const warn = (check: string, message: string) => f.push({ level: "warning", check, message });
  const { meta, body } = src;
  const lang = meta.lang ?? "de";

  if (meta.to.length > LAYOUT.maxAddressLines) err("address", `The recipient has ${meta.to.length} lines; the window fits ${LAYOUT.maxAddressLines}.`);
  for (const l of meta.to) if (l.length > LAYOUT.maxAddressChars) warn("address", `Address line may be too wide for the window: "${l}".`);
  const cityLine = [...meta.to].reverse().find((l) => /^\d{4,5}\s+\S/.test(l) || /^[A-Z]{1,2}-?\d{4,5}\s/.test(l));
  const last = meta.to[meta.to.length - 1];
  if (!cityLine) warn("address", "No line with postcode and city found in the recipient address.");
  else if (cityLine !== last && !/^[A-ZÄÖÜ\s]+$/.test(last)) warn("address", `The postcode line should be the last line (or be followed only by the country in capitals): "${last}".`);
  if (!meta.from.some((l) => /^\d{4,5}\s+\S/.test(l))) warn("sender", "No postcode and city in the sender lines.");
  if (meta.from.join(" - ").length > 90) warn("sender", "The sender line above the address is long; it may not fit the window.");

  const d = new Date(`${meta.date}T12:00:00`);
  if (Number.isNaN(d.getTime())) err("date", `Not a valid date: ${meta.date}.`);
  else {
    const days = Math.round((d.getTime() - today.getTime()) / 86_400_000);
    if (days > 14) warn("date", `The date is ${days} days in the future.`);
    if (days < -14) warn("date", `The date is ${-days} days in the past; update it before posting.`);
  }

  if (meta.subject.length > 110) warn("subject", "The subject is long; keep it to one or two lines.");
  if (!body) err("body", "The letter has no text.");
  else {
    const first = body.split("\n")[0].trim();
    if (!/,$/.test(first)) warn("body", `The text doesn't start with a salutation ending in a comma ("Sehr geehrte Damen und Herren,"): "${first.slice(0, 60)}".`);
    const lastLine = body.trim().split("\n").pop()!.trim();
    if (/^(mit )?(freundlichen|besten|herzlichen) grüßen|^(kind|best) regards|^sincerely/i.test(lastLine))
      warn("body", `The text ends with a closing ("${lastLine}"); the closing is added from the front matter, so it would appear twice.`);
    if (/\{\{|\[\s*(TODO|XXX|\.\.\.)\s*\]|TODO/i.test(body)) err("body", "The text still has a placeholder (TODO, [...], {{ }}).");
  }

  for (const a of attachmentList(meta)) {
    if (!a.file) continue;
    const file = isAbsolute(a.file) ? a.file : resolve(folder, a.file);
    if (!existsSync(file)) err("attachments", `Attachment file not found: ${a.file}.`);
  }
  if (lang === "de" && /\bAnlage/.test(body) && !meta.attachments?.length) warn("attachments", "The text mentions an Anlage but no attachments are listed.");
  return f;
}

export type PdfInfo = { pages: number; sizesOk: boolean; bytes: number; nonEmbeddedFonts: string[]; sourceHash?: string };

/** Checks on a rendered or signed PDF: page format, size, embedded fonts. */
export async function inspectPdf(path: string): Promise<{ info: PdfInfo; findings: Finding[] }> {
  const bytes = readFileSync(path);
  const pdf = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const findings: Finding[] = [];
  let sizesOk = true;
  pdf.getPages().forEach((p, i) => {
    const { width, height } = p.getSize();
    if (Math.abs(width - 595.28) > 3 || Math.abs(height - 841.89) > 3) {
      sizesOk = false;
      findings.push({ level: "error", check: "page format", message: `Page ${i + 1} is ${Math.round(width / MM)}x${Math.round(height / MM)} mm, not A4 portrait.` });
    }
  });
  const nonEmbedded = new Set<string>();
  const ctx = pdf.context;
  for (const [, obj] of ctx.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFDict) || obj.get(PDFName.of("Type")) !== PDFName.of("Font")) continue;
    const subtype = obj.get(PDFName.of("Subtype"));
    if (subtype === PDFName.of("Type0") || subtype === PDFName.of("Type3")) continue; // descendants are checked on their own
    let desc = obj.get(PDFName.of("FontDescriptor"));
    if (desc instanceof PDFRef) desc = ctx.lookup(desc);
    const embedded =
      desc instanceof PDFDict && ["FontFile", "FontFile2", "FontFile3"].some((k) => (desc as PDFDict).get(PDFName.of(k)) !== undefined);
    if (!embedded) nonEmbedded.add(String(obj.get(PDFName.of("BaseFont")) ?? "unknown").replace(/^\//, ""));
  }
  if (nonEmbedded.size) findings.push({ level: "warning", check: "fonts", message: `Fonts not embedded (print services may substitute them): ${[...nonEmbedded].join(", ")}.` });
  if (bytes.length > LAYOUT.maxPdfBytes) findings.push({ level: "error", check: "file size", message: `The PDF is ${(bytes.length / 1048576).toFixed(1)} MB; emailbrief.de takes up to 15 MB.` });
  const kw = pdf.getKeywords() ?? "";
  const sourceHash = kw.split(/[\s,;]+/).find((k) => k.startsWith(HASH_PREFIX))?.slice(HASH_PREFIX.length);
  return { info: { pages: pdf.getPageCount(), sizesOk, bytes: bytes.length, nonEmbeddedFonts: [...nonEmbedded], sourceHash }, findings };
}

/** PNG of the PDF's first page (macOS sips), for the preview. */
export function previewPng(pdfPath: string, widthPx = 900): Buffer | null {
  try {
    const dir = mkdtempSync(join(tmpdir(), "letter-preview-"));
    const out = join(dir, "page1.png");
    execFileSync("sips", ["-s", "format", "png", "--resampleWidth", String(widthPx), pdfPath, "--out", out], { stdio: "ignore", timeout: 30_000 });
    return readFileSync(out);
  } catch {
    return null;
  }
}

// ---- High-level operations used by the tools ----

export function readLetterSource(paths: LetterPaths): LetterSource {
  if (!existsSync(paths.source)) throw new Error(`Letter source not found: ${paths.source}`);
  return parseLetter(readFileSync(paths.source, "utf8"));
}

export async function renderToFiles(path: string, content?: string, signaturePath?: string) {
  const paths = letterPaths(path);
  if (existsSync(paths.source)) {
    const old = parseLetterLoose(readFileSync(paths.source, "utf8"));
    if ((old?.post as { token?: string } | undefined)?.token)
      throw new Error("This letter has already been posted; write a new letter instead of changing it.");
  }
  if (content !== undefined) {
    parseLetter(content); // validate before writing
    mkdirSync(paths.folder, { recursive: true });
    writeFileSync(paths.source, content);
  }
  const src = readLetterSource(paths);
  const findings = checkSource(src, paths.folder);
  if (findings.some((f) => f.level === "error")) return { paths, rendered: false, findings };
  const res = await renderLetter(src, paths.folder, pngAspect(signaturePath));
  writeFileSync(paths.pdf, res.pdf);
  const staleSigned = existsSync(paths.signedPdf);
  return {
    paths,
    rendered: true,
    letterPages: res.letterPages,
    totalPages: res.totalPages,
    appended: res.appended.map((a) => ({ label: a.label, pages: a.pages })),
    signature: res.signature,
    findings,
    staleSigned,
  };
}

function parseLetterLoose(raw: string): Record<string, unknown> | null {
  try {
    return parseDocument(splitFrontMatter(raw).yaml).toJS() as Record<string, unknown>;
  } catch {
    return null;
  }
}

export async function checkLetter(path: string) {
  const paths = letterPaths(path);
  const findings: Finding[] = [];
  let src: LetterSource | undefined;
  if (existsSync(paths.source)) {
    try {
      src = readLetterSource(paths);
      findings.push(...checkSource(src, paths.folder));
    } catch (e) {
      findings.push({ level: "error", check: "source", message: (e as Error).message });
    }
  } else findings.push({ level: "warning", check: "source", message: "No Markdown source next to the PDF; only the PDF was checked." });

  // Which PDF: the one named, else the signed copy if there is one, else the rendered one.
  const named = extname(path).toLowerCase() === ".pdf" ? (/-signed\.pdf$/i.test(path) ? paths.signedPdf : paths.pdf) : undefined;
  const pdfPath = named ?? (existsSync(paths.signedPdf) ? paths.signedPdf : paths.pdf);
  let info: PdfInfo | undefined;
  let preview: Buffer | null = null;
  if (!existsSync(pdfPath)) findings.push({ level: "error", check: "pdf", message: `No PDF yet (${basename(pdfPath)}); render the letter first.` });
  else {
    const r = await inspectPdf(pdfPath);
    info = r.info;
    findings.push(...r.findings);
    if (src && info.sourceHash && info.sourceHash !== sourceHash(src.raw))
      findings.push({ level: "error", check: "pdf", message: "The source was changed after this PDF was made; render (and sign) again." });
    if (pdfPath === paths.pdf && existsSync(paths.signedPdf) && statSync(paths.pdf).mtimeMs > statSync(paths.signedPdf).mtimeMs + 1000)
      findings.push({ level: "warning", check: "signature", message: "The signed copy is older than the rendered PDF; sign the new one again." });
    preview = previewPng(pdfPath);
  }
  const signed = pdfPath === paths.signedPdf || /-signed\.pdf$/i.test(pdfPath);
  if (!signed) findings.push({ level: "warning", check: "signature", message: "This PDF isn't signed (no '-signed' copy)." });
  const ok = !findings.some((f) => f.level === "error");
  return {
    ok,
    pdf: existsSync(pdfPath) ? pdfPath : undefined,
    signed,
    source: existsSync(paths.source) ? paths.source : undefined,
    pages: info?.pages,
    sizeKb: info ? Math.round(info.bytes / 1024) : undefined,
    recipient: src?.meta.to,
    subject: src?.meta.subject,
    date: src?.meta.date,
    attachments: src ? attachmentList(src.meta).map((a) => a.label) : undefined,
    posted: src?.meta.post,
    findings,
    preview,
  };
}

/** Record posting state in the letter's front matter (if the source exists). */
export function recordPost(paths: LetterPaths, post: Record<string, unknown>): boolean {
  if (!existsSync(paths.source)) return false;
  const raw = readFileSync(paths.source, "utf8");
  writeFileSync(paths.source, setFrontMatterKey(raw, "post", post));
  return true;
}

