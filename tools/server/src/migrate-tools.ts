// Migration of notes from before the front-matter format (see
// docs/design-sessions-and-knowledge.md, sections 3 and 7). The model judges the
// fields from the Status text; this file does everything mechanical and makes
// sure no line gets lost: originals are copied to Archive/ and the copy is read
// back before a note is changed.

import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import * as drive from "./drive.ts";
import { addLogEntries, isDate, logPath, markOldStatus, matterRef, parseNote, today, updateFrontMatter, validateMatter, type LogEntry } from "./matters.ts";

/** Runs a tool body and turns its result or error into an MCP result (from index.ts). */
type Run = (fn: () => Promise<unknown>) => Promise<any>;

/** File access, replaceable in tests (to fail a write on purpose). */
export type NotesIO = {
  list: (path: string) => Promise<{ name: string; kind: string }[]>;
  read: (path: string) => Promise<string>;
  write: (path: string, content: string) => Promise<unknown>;
};

const driveIO: NotesIO = {
  list: (path) => drive.notesList(path),
  read: async (path) => (await drive.notesRead(path)).content,
  write: (path, content) => drive.notesWrite(path, content),
};

// ---------------------------------------------------------------- reading an old note

type Section = { heading: string | null; lines: string[] };

/** The text before the first "## " heading (heading null), then one part per "## " section. */
function sections(text: string): Section[] {
  const out: Section[] = [{ heading: null, lines: [] }];
  let fenced = false;
  for (const line of text.replace(/^\uFEFF/, "").split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
    if (!fenced && /^##[ \t]+/.test(line)) out.push({ heading: line.trimEnd(), lines: [] });
    else out[out.length - 1].lines.push(line);
  }
  return out;
}

const isStatus = (s: Section) => /^##[ \t]+Status\b/i.test(s.heading ?? "");
const isHistory = (s: Section) => /^##[ \t]+History\b/i.test(s.heading ?? "");

/** Without blank lines at the start and end. */
function trimBlank(lines: string[]): string[] {
  let a = 0;
  let b = lines.length;
  while (a < b && !lines[a].trim()) a++;
  while (b > a && !lines[b - 1].trim()) b--;
  return lines.slice(a, b);
}

const BULLET = /^[-*+][ \t]+/;
const ISO_START = /^(?:[-*+][ \t]+)?(\*\*)?(\d{4}-\d{2}-\d{2})(?!\d)(\*\*)?/;
const GERMAN_START = /^(?:[-*+][ \t]+)?(?:\*\*)?(\d{1,2})\.(\d{1,2})\.(\d{4})(?!\d)/;

/** The date an entry starts with and its text without that date, or null. */
function dated(first: string): LogEntry | null {
  const whole = first.replace(BULLET, "");
  const iso = ISO_START.exec(first);
  if (iso) {
    const date = iso[2];
    if (!isDate(date)) return null;
    // Cut the date off only where plain text follows; "2026-12-19..22", "2026-12-19, 12-21" or bold stay whole.
    const rest = first.slice(iso[0].length);
    const sep = /^(?:[ \t]*[:—–][ \t]+|[ \t]+[-—–:][ \t]+|[ \t]+)/.exec(rest);
    const text = sep && !iso[1] && !iso[3] ? rest.slice(sep[0].length) : "";
    const continuesDate = !text || /^(?:[-–—+.…,/&]|(?:to|bis|and|und)\b)/i.test(text);
    return { date, text: continuesDate ? whole : text };
  }
  const de = GERMAN_START.exec(first);
  if (de) {
    const date = `${de[3]}-${de[2].padStart(2, "0")}-${de[1].padStart(2, "0")}`;
    return isDate(date) ? { date, text: whole } : null;
  }
  return null;
}

/** One log entry; further lines are indented under the bullet. */
function entry(head: LogEntry, more: string[]): LogEntry {
  const rest = trimBlank(more);
  const indents = rest.filter((l) => l.trim()).map((l) => l.length - l.trimStart().length);
  const min = indents.length ? Math.min(...indents) : 0;
  const gap = more.length && !more[0].trim() ? [""] : [];
  const lines = [head.text.trimEnd(), ...gap, ...rest.map((l) => (l.trim() ? `  ${l.slice(min).trimEnd()}` : ""))];
  return { date: head.date, text: lines.join("\n") };
}

/** Split a History section into dated entries and everything else (kept as written). */
function parseHistory(lines: string[]): { entries: LogEntry[]; undated: string[] } {
  type Block = { lines: string[]; blankBefore: boolean };
  const blocks: Block[] = [];
  let blank = false;
  for (const line of lines) {
    const current = blocks[blocks.length - 1];
    if (!line.trim()) {
      blank = true;
      current?.lines.push("");
      continue;
    }
    const starts = BULLET.test(line) || /^#/.test(line) || /^\d{4}-\d{2}-\d{2}(?!\d)/.test(line);
    // Indented lines and lines directly below belong to the entry above.
    const belongs = current && !starts && !/^#/.test(current.lines[0]) && (/^[ \t]/.test(line) || !blank);
    if (belongs) current.lines.push(line);
    else blocks.push({ lines: [line], blankBefore: blank });
    blank = false;
  }
  const entries: LogEntry[] = [];
  const undated: string[] = [];
  for (const block of blocks) {
    const body = trimBlank(block.lines);
    const head = dated(body[0]);
    if (head) entries.push(entry(head, body.slice(1)));
    else {
      if (undated.length && block.blankBefore) undated.push("");
      undated.push(...body);
    }
  }
  return { entries, undated };
}

export type OldNote = {
  title: string;
  status: string;
  entries: LogEntry[];
  undated: string[];
  /** Headings of History sections that say more than "## History". */
  historyHeadings: string[];
  questions: string;
  otherSections: string[];
};

export function readOldNote(text: string): OldNote {
  const parts = sections(text);
  const history = parts.filter(isHistory).map((s) => parseHistory(s.lines));
  return {
    title: /^#[ \t]+(.+)$/m.exec(text)?.[1].trim() ?? "",
    status: parts.filter(isStatus).map((s) => [s.heading!, ...trimBlank(s.lines)].join("\n")).join("\n\n"),
    entries: history.flatMap((h) => h.entries),
    undated: history.flatMap((h) => h.undated),
    historyHeadings: parts.filter(isHistory).map((s) => s.heading!).filter((h) => !/^##[ \t]+History$/i.test(h)),
    questions: parts.filter((s) => /question|frage/i.test(s.heading ?? "")).map((s) => [s.heading!, ...trimBlank(s.lines)].join("\n")).join("\n\n"),
    otherSections: parts.filter((s) => s.heading && !isStatus(s) && !isHistory(s)).map((s) => s.heading!.replace(/^##[ \t]+/, "")),
  };
}

// ---------------------------------------------------------------- building the new files

/** The body without History; the Status text under a heading that says it is the old one. */
function newBody(text: string, old: OldNote, day: string): string {
  const blocks: string[] = [];
  let undatedDone = false;
  for (const s of sections(text)) {
    const lines = trimBlank(s.lines);
    if (isHistory(s)) {
      if (undatedDone || !old.undated.length) continue;
      undatedDone = true;
      // If nothing goes to log.md, a longer History heading has to stay here.
      const headings = old.entries.length ? [] : old.historyHeadings.map((h) => `Original heading: ${h}`);
      blocks.push(["## Undated history", "", ...headings, ...(headings.length ? [""] : []), ...old.undated].join("\n"));
    } else if (isStatus(s)) {
      const original = /^##[ \t]+Status$/.test(s.heading!) ? [] : [`Original heading: ${s.heading}`, ""];
      blocks.push([`## Status before migration (${day})`, "", ...original, ...lines].join("\n").trimEnd());
    } else if (s.heading) blocks.push([s.heading, "", ...lines].join("\n").trimEnd());
    else if (lines.length) blocks.push(lines.join("\n"));
  }
  if (!old.entries.length && !old.undated.length && old.historyHeadings.length) {
    blocks.push(old.historyHeadings.map((h) => `Original heading: ${h}`).join("\n"));
  }
  return markOldStatus(`${blocks.join("\n\n")}\n`);
}

/** The bullets of a log.md, per day. */
function logBlocks(log: string): Map<string, string[]> {
  const days = new Map<string, string[]>();
  let day = "";
  let block: string[] | null = null;
  const flush = () => {
    if (block) days.set(day, [...(days.get(day) ?? []), block.join("\n").trimEnd()]);
    block = null;
  };
  for (const line of log.split(/\r?\n/)) {
    const h = /^## (\d{4}-\d{2}-\d{2})[ \t]*$/.exec(line);
    if (h) {
      flush();
      day = h[1];
    } else if (line.startsWith("- ")) {
      flush();
      block = [line];
    } else block?.push(line);
  }
  flush();
  return days;
}

/**
 * Add the old entries to a log.md, leaving out those already there (a second run
 * after a crash). Returns null if there is nothing to add.
 */
function newLog(existing: string | null, old: OldNote): string | null {
  if (!old.entries.length) return null;
  let log = existing ?? "";
  const notes = old.historyHeadings.map((h) => `Original heading: ${h}`).filter((n) => !log.includes(n));
  if (notes.length) {
    const at = log.search(/^## \d{4}-\d{2}-\d{2}/m);
    const head = (at < 0 ? log : log.slice(0, at)).trim() || "# Log";
    log = `${head}\n\n${notes.join("\n")}\n\n${at < 0 ? "" : log.slice(at)}`;
  }
  const there = logBlocks(log);
  const missing = old.entries.filter((e) => {
    const list = there.get(e.date);
    const i = list?.indexOf(`- ${e.text}`.trimEnd()) ?? -1;
    if (i >= 0) list!.splice(i, 1);
    return i < 0;
  });
  if (!missing.length && !notes.length) return null;
  // addLogEntries puts an entry on one line; hand it markers so that longer entries keep their lines.
  const marked = addLogEntries(log, missing.map((e, i) => ({ date: e.date, text: `\u0000${i}\u0000` })));
  return marked.replace(/\u0000(\d+)\u0000/g, (_, i) => missing[Number(i)].text);
}

/** Lines of the old note that are in none of the new texts; must be empty. */
export function lostLines(original: string, ...texts: string[]): string[] {
  const all = texts.join("\n");
  return original
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => {
      if (!l || /^##[ \t]+History$/i.test(l) || all.includes(l)) return false;
      const entry = dated(l);
      return !(entry && all.includes(entry.text.trim()) && all.includes(`## ${entry.date}`));
    });
}

// ---------------------------------------------------------------- plan

const isFolder = (f: { kind: string }) => f.kind === "folder";

export async function migrationPlan(entity?: string, io: NotesIO = driveIO) {
  const notes: unknown[] = [];
  const profiles: unknown[] = [];
  const foldersWithoutNotes: string[] = [];
  const unreadable: { path: string; error: string }[] = [];
  let migrated = 0;
  const entities = (await io.list("Entities")).filter(isFolder).map((f) => f.name);
  if (entity && !entities.includes(entity)) throw new Error(`No entity folder "${entity}". There are: ${entities.join(", ")}.`);
  for (const name of entity ? [entity] : entities) {
    const base = `Entities/${name}`;
    const inside = await io.list(base);
    const profile = `${base}/profile.md`;
    if (inside.some((f) => f.name === "profile.md")) {
      try {
        const text = await io.read(profile);
        if (!parseNote(text).hasFrontMatter) profiles.push({ path: profile, title: /^#[ \t]+(.+)$/m.exec(text)?.[1].trim() ?? "" });
      } catch (e) {
        unreadable.push({ path: profile, error: (e as Error).message });
      }
    }
    if (!inside.some((f) => f.name === "Matters" && isFolder(f))) continue;
    for (const matter of (await io.list(`${base}/Matters`)).filter(isFolder)) {
      const folder = `${base}/Matters/${matter.name}`;
      const path = `${folder}/notes.md`;
      try {
        const files = await io.list(folder);
        if (!files.some((f) => f.name === "notes.md")) {
          foldersWithoutNotes.push(folder);
          continue;
        }
        const text = await io.read(path);
        if (parseNote(text).hasFrontMatter) {
          migrated++;
          continue;
        }
        const old = readOldNote(text);
        notes.push({
          path,
          title: old.title,
          status: old.status,
          ...(old.questions ? { questions: old.questions } : {}),
          ...(old.otherSections.length ? { otherSections: old.otherSections } : {}),
          historyEntries: old.entries.length,
          undatedLines: old.undated.filter((l) => l.trim()),
          logExists: files.some((f) => f.name === "log.md"),
        });
      } catch (e) {
        unreadable.push({ path, error: (e as Error).message });
      }
    }
  }
  return { notes, profiles, foldersWithoutNotes, alreadyMigrated: migrated, ...(unreadable.length ? { unreadable } : {}) };
}

// ---------------------------------------------------------------- migrate

const FIELD_ORDER = ["title", "description", "entity", "matter_status", "next_action", "turn", "due", "deadline", "amount", "payment", "question", "checked", "tags", "verified"];
const PROFILE = /^Entities\/([^/]+)\/profile\.md$/;

export type MigrationItem = { path: string; fields: Record<string, unknown> };

/** Whether there is a file or folder at this path. A failed listing is an error, not "no". */
async function exists(io: NotesIO, path: string): Promise<boolean> {
  let parent = "";
  for (const name of path.split("/")) {
    if (!(await io.list(parent)).some((f) => f.name === name)) return false;
    parent = parent ? `${parent}/${name}` : name;
  }
  return true;
}

/** Copy a file into the archive and read the copy back. An earlier, different copy is never overwritten. */
async function archive(io: NotesIO, path: string, content: string, day: string): Promise<string> {
  const base = `Archive/notes-before-migration-${day}/${path}`;
  for (let n = 1; n <= 20; n++) {
    const target = n === 1 ? base : base.replace(/\.md$/, ` (${n}).md`);
    const taken = await exists(io, target);
    if (!taken) await io.write(target, content);
    const copy = await io.read(target);
    if (copy === content) return target;
    if (!taken) throw new Error(`The archive copy ${target} differs from the original, so nothing was changed.`);
  }
  throw new Error(`Too many archive copies of ${path}.`);
}

async function writeVerified(io: NotesIO, path: string, content: string) {
  await io.write(path, content);
  if ((await io.read(path)) !== content) throw new Error(`${path} doesn't read back as written. The original is in the Archive folder.`);
}

function profileContent(text: string, fields: Record<string, unknown>) {
  const extra = Object.keys(fields).filter((k) => k !== "title" && k !== "description" && k !== "type");
  if (extra.length) throw new Error(`A profile only takes title and description (not ${extra.join(", ")}).`);
  if (typeof fields.title !== "string" || !fields.title.trim()) throw new Error("title is missing");
  if (fields.description !== undefined && typeof fields.description !== "string") throw new Error("description must be text");
  const body = text.replace(/^\uFEFF/, "");
  return updateFrontMatter(body, { type: "Profile", title: fields.title, description: fields.description || undefined });
}

function matterFields(entity: string, fields: Record<string, unknown>) {
  const unknown = Object.keys(fields).filter((k) => !FIELD_ORDER.includes(k) && k !== "type");
  if (unknown.length) throw new Error(`Unknown field: ${unknown.join(", ")}. Fields are ${FIELD_ORDER.join(", ")}.`);
  if (fields.entity !== undefined && fields.entity !== entity) throw new Error(`entity comes from the path (${entity}).`);
  if (fields.type !== undefined && fields.type !== "Matter") throw new Error("type is always Matter.");
  const data: Record<string, unknown> = { type: "Matter" };
  for (const key of FIELD_ORDER) {
    const value = key === "entity" ? entity : fields[key];
    if (value !== undefined && value !== null && value !== "") data[key] = value;
  }
  const problems = validateMatter(data);
  if (problems.length) throw new Error(problems.join("; "));
  return data;
}

async function migrateOne(item: MigrationItem, dryRun: boolean, day: string, io: NotesIO) {
  const path = item.path.split("/").map((s) => s.trim()).filter(Boolean).join("/");
  const profile = PROFILE.exec(path);
  if (profile) {
    if (profile[1] === "." || profile[1] === "..") throw new Error(`Invalid path: ${path}`);
    const text = await io.read(path);
    if (parseNote(text).hasFrontMatter) return { path, status: "skipped", reason: "already has front matter" };
    const next = profileContent(text, item.fields);
    const lost = lostLines(text, next);
    if (lost.length) throw new Error(`Not changed: these lines would be lost: ${lost.join(" | ")}`);
    if (dryRun) return { path, status: "would migrate", frontMatter: parseNote(next).data };
    const copy = await archive(io, path, text, day);
    if ((await io.read(path)) !== text) throw new Error("The file changed while it was being migrated; run again.");
    await writeVerified(io, path, next);
    return { path, status: "migrated", archived: copy };
  }

  const ref = matterRef(path);
  if (!path.endsWith("/notes.md") || path.split("/").length !== 5) throw new Error("Give the path of a matter's notes.md or of a profile.md.");
  const text = await io.read(path);
  if (parseNote(text).hasFrontMatter) return { path, status: "skipped", reason: "already migrated" };
  const data = matterFields(ref.entity, item.fields);
  const old = readOldNote(text);
  const logFile = logPath(ref);
  const hasLog = (await io.list(path.slice(0, -"/notes.md".length))).some((f) => f.name === "log.md");
  const oldLog = hasLog ? await io.read(logFile) : null;
  const log = newLog(oldLog, old);
  const next = updateFrontMatter(newBody(text, old, day), data);
  const lost = lostLines(text, next, log ?? oldLog ?? "");
  if (lost.length) throw new Error(`Not changed: these lines would be lost: ${lost.join(" | ")}`);
  const summary = {
    frontMatter: data,
    historyEntries: old.entries.length,
    undatedLines: old.undated.filter((l) => l.trim()).length,
    log: log === null ? "unchanged" : hasLog ? "added to" : "created",
  };
  if (dryRun) return { path, status: "would migrate", ...summary };

  const copy = await archive(io, path, text, day);
  if (oldLog !== null) await archive(io, logFile, oldLog, day);
  if ((await io.read(path)) !== text) throw new Error("The note changed while it was being migrated; run again.");
  // log.md first: after a crash the note is still old, and a second run skips the entries already there.
  if (log !== null) await writeVerified(io, logFile, log);
  await writeVerified(io, path, next);
  return { path, status: "migrated", ...summary, archived: copy };
}

export async function migrateNotes(items: MigrationItem[], dryRun = true, io: NotesIO = driveIO) {
  const day = today();
  const results: ({ path: string; status: string } & Record<string, unknown>)[] = [];
  // One after the other: Drive creates a folder twice if two writes ask for it at once.
  for (const item of items) {
    try {
      results.push(await migrateOne(item, dryRun, day, io));
    } catch (e) {
      results.push({ path: item.path, status: "failed", error: (e as Error).message });
    }
  }
  const count = (status: string) => results.filter((r) => r.status === status).length;
  return {
    dryRun,
    ...(dryRun ? { wouldMigrate: count("would migrate") } : { migrated: count("migrated"), archive: `Archive/notes-before-migration-${day}` }),
    skipped: count("skipped"),
    failed: count("failed"),
    results,
  };
}

// ---------------------------------------------------------------- tools

export function registerMigrationTools(server: McpServer, run: Run) {
  server.registerTool(
    "notes_migration_plan",
    {
      title: "Plan the notes migration",
      description:
        "For notes from before the front-matter format: lists every matter note without front matter (path, title, full Status text, question sections, number of dated History entries, lines without a date, whether a log.md exists), " +
        "matter folders without notes.md, and profiles without front matter. Changes nothing. Follow the migrate-notes skill.",
      inputSchema: { entity: z.string().optional().describe("Only this entity (its folder name). Default: all.") },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async ({ entity }) => run(() => migrationPlan(entity)),
  );

  server.registerTool(
    "notes_migrate",
    {
      title: "Migrate notes",
      description:
        "Converts old notes: `fields` become the front matter, History moves to log.md, the Status text stays in the note under 'Status before migration'. " +
        "Each original is first copied to Archive/notes-before-migration-<date>/ and the copy checked. Already migrated notes are skipped. " +
        "dryRun is true unless set to false; write only after the user has seen the fields and agreed. " +
        "Fields of a matter (type and entity come from the path): title, description, matter_status (open|waiting|closed|info), next_action (needed if open), turn (user|assistant|other), " +
        "due (YYYY-MM-DD, needed if waiting), deadline (YYYY-MM-DD), amount (number, EUR), payment (unpaid|prepared|paid|none), question, checked (YYYY-MM-DD), tags (list). For a profile.md: title, description.",
      inputSchema: {
        notes: z
          .array(z.object({ path: z.string().describe("Path of a notes.md or profile.md, as notes_migration_plan gives it."), fields: z.record(z.string(), z.unknown()) }))
          .min(1),
        dryRun: z.boolean().optional().describe("Default true: check and report only."),
      },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: true },
    },
    async ({ notes, dryRun }) => run(() => migrateNotes(notes, dryRun ?? true)),
  );
}
