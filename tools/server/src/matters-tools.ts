// The matter tools: overview, update and close (docs/design-sessions-and-knowledge.md,
// sections 3, 4 and 6). The format itself is in matters.ts; this file is the Drive side.
// With the synced folder everything is read from disk, otherwise through the connector.

import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { existsSync, readdirSync, statSync } from "node:fs";
import { basename, dirname, join, relative } from "node:path";
import { pathToFileURL } from "node:url";
import { z } from "zod";
import * as drive from "./drive.ts";
import { checkboxes } from "../../graph/extract.ts";
import { indexNote } from "./index-check.ts";
import * as local from "./local.ts";
import {
  GENERATED_MARKER,
  MATTER_STATUS,
  PAYMENT,
  TURN,
  addLogEntries,
  frontOf,
  isDate,
  logPath,
  markOldStatus,
  matterFolder,
  matterRef,
  notePath,
  parseNote,
  today,
  updateFrontMatter,
  validateMatter,
  type MatterRef,
} from "./matters.ts";
import { documentsPath, isWithin } from "./places.ts";
import { notRecorded } from "./not-recorded.ts";
import { MIN_QUOTE, amountIn, quoteIn, quoteLongEnough, withLinks, type LinkedDocument } from "./recording.ts";
import {
  RELATIONS_KEY,
  partyNote,
  RELATION_TYPES,
  TYPE_NAMES,
  isUntil,
  linkedPath,
  noteRelations,
  putRelation,
  rootLink,
  spellings,
  type NoteRelation,
  type RelationType,
} from "./relations.ts";
import { liveStore, sync, textOf } from "./text-store.ts";

/** Runs a tool body and turns its result or error into an MCP result (from index.ts). */
type Run = (fn: () => Promise<unknown>) => Promise<any>;

const msg = (e: unknown) => (e as Error)?.message ?? String(e);
const str = (v: unknown) => (typeof v === "string" && v.trim() ? v : undefined);
const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();

// ---------------------------------------------------------------- files

/** Read from the synced folder; undefined if there is none (or macOS blocks it). */
function onDisk<T>(fn: (assistant: string) => T): { value: T } | undefined {
  const ld = local.localDrive();
  return ld ? local.tryLocal(() => ({ value: fn(ld.assistant) })) : undefined;
}

/** A note's text, or undefined if there is no such file. Any other failure throws. */
async function readMaybe(path: string): Promise<string | undefined> {
  const hit = onDisk((root) => {
    const p = local.inside(root, ...path.split("/"));
    return existsSync(p) ? local.readText(p).content : undefined;
  });
  if (hit) return hit.value;
  try {
    return (await drive.notesRead(path)).content;
  } catch (e) {
    if (/^(No note at|Folder not found)/.test(msg(e))) return undefined;
    throw e;
  }
}

// ---------------------------------------------------------------- finding the notes

/** modified: when notes.md was last written (every matter_update writes it), as a local date. */
type FoundNote = { ref: MatterRef; modified?: string; read: () => Promise<string> };
type Scan = { entities: string[]; notes: FoundNote[]; withoutNote: string[]; failed: { path: string; reason: string }[] };

const wanted = (name: string, only?: string) => !only || name.toLowerCase() === only.toLowerCase();

function scanDisk(root: string, only?: string): Scan {
  const out: Scan = { entities: [], notes: [], withoutNote: [], failed: [] };
  const base = join(root, "Entities");
  if (!existsSync(base)) return out;
  const folders = (dir: string) => local.listDir(dir).filter((e) => e.kind === "folder").map((e) => e.name);
  for (const entity of folders(base)) {
    out.entities.push(entity);
    if (!wanted(entity, only)) continue;
    try {
      const matters = join(base, entity, "Matters");
      if (!existsSync(matters)) continue;
      for (const matter of folders(matters)) {
        const file = join(matters, matter, "notes.md");
        if (existsSync(file)) out.notes.push({ ref: { entity, matter }, modified: today(statSync(file).mtime), read: async () => local.readText(file).content });
        else out.withoutNote.push(matterFolder({ entity, matter }));
      }
    } catch (e) {
      out.failed.push({ path: `Entities/${entity}/Matters`, reason: `can't be listed: ${msg(e)}` });
    }
  }
  return out;
}

/** Through the connector: list the folders, then find all notes.md with one search. */
async function scanDrive(only?: string): Promise<Scan> {
  const out: Scan = { entities: [], notes: [], withoutNote: [], failed: [] };
  const isFolder = (f: drive.DriveFile) => f.mimeType === "application/vnd.google-apps.folder";
  const top = await drive.listFolder(await drive.resolveFolder("Entities", false));
  const matterFolders = new Map<string, MatterRef>();
  for (const e of top.filter(isFolder)) {
    out.entities.push(e.title);
    if (!wanted(e.title, only)) continue;
    try {
      const matters = (await drive.listFolder(e.id)).find((f) => isFolder(f) && f.title === "Matters");
      if (!matters) continue;
      for (const m of (await drive.listFolder(matters.id)).filter(isFolder)) matterFolders.set(m.id, { entity: e.title, matter: m.title });
    } catch (err) {
      out.failed.push({ path: `Entities/${e.title}/Matters`, reason: `can't be listed: ${msg(err)}` });
    }
  }
  if (!matterFolders.size) return out;
  for (const file of await drive.search("title = 'notes.md'", 2000)) {
    const ref = file.parentId ? matterFolders.get(file.parentId) : undefined;
    if (!ref) continue;
    matterFolders.delete(file.parentId!);
    out.notes.push({ ref, modified: file.modifiedTime ? today(new Date(file.modifiedTime)) : undefined, read: async () => local.readText((await drive.downloadFile(file.id)).path).content });
  }
  out.withoutNote = [...matterFolders.values()].map(matterFolder).sort((a, b) => a.localeCompare(b));
  return out;
}

async function scan(only?: string): Promise<Scan> {
  return onDisk((root) => scanDisk(root, only))?.value ?? scanDrive(only);
}

// ---------------------------------------------------------------- overview

type Row = {
  path: string;
  entity: string;
  title: string;
  description?: string;
  matter_status?: string;
  next_action?: string;
  turn?: string;
  due?: string;
  daysLeft?: number;
  deadline?: string;
  deadlineDaysLeft?: number;
  amount?: number;
  payment?: string;
  question?: string;
  checked?: string;
  /** Unticked "- [ ]" lines of the note, without those kept as history. */
  tasks?: string[];
};

const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);
/** The earlier of the next step's date and the deadline. */
const nextDate = (r: Row) => [r.due, r.deadline].filter(Boolean).sort()[0] ?? "9999";
const byDue = (a: Row, b: Row) => nextDate(a).localeCompare(nextDate(b)) || a.path.localeCompare(b.path);

function row(ref: MatterRef, { data, body }: { data: Record<string, unknown>; body: string }, now: string): Row {
  const tasks = checkboxes(body).filter((c) => !c.done && !c.old && c.text).map((c) => c.text);
  const due = isDate(data.due) ? data.due : undefined;
  const deadline = isDate(data.deadline) ? data.deadline : undefined;
  const status = str(data.matter_status);
  return {
    path: matterFolder(ref),
    entity: ref.entity,
    title: str(data.title) ?? ref.matter,
    description: str(data.description),
    matter_status: (MATTER_STATUS as readonly string[]).includes(status ?? "") ? status : undefined,
    next_action: str(data.next_action),
    turn: str(data.turn),
    due,
    daysLeft: due ? daysBetween(now, due) : undefined,
    deadline,
    deadlineDaysLeft: deadline ? daysBetween(now, deadline) : undefined,
    amount: typeof data.amount === "number" && Number.isFinite(data.amount) ? data.amount : undefined,
    payment: str(data.payment),
    question: str(data.question),
    checked: isDate(data.checked) ? data.checked : undefined,
    tasks: tasks.length ? tasks : undefined,
  };
}

export async function mattersOverview(opts: { entity?: string; include?: "active" | "all"; writeIndex?: boolean; changedSince?: string } = {}) {
  const now = today();
  if (opts.changedSince && !isDate(opts.changedSince)) throw new Error(`changedSince must be a date like 2026-12-31 (is "${opts.changedSince}").`);
  // The index always covers everything, whatever is asked for.
  const found = await scan(opts.writeIndex ? undefined : opts.entity);
  if (opts.entity && !found.entities.some((e) => wanted(e, opts.entity))) {
    throw new Error(`No entity "${opts.entity}". There are: ${found.entities.join(", ") || "none"}.`);
  }

  const rows: Row[] = [];
  const modified = new Map<string, string | undefined>();
  const problems: { path: string; title?: string; problems: string[] }[] = found.failed.map((f) => ({ path: f.path, problems: [f.reason] }));
  const notMigrated: { path: string; entity: string; matter: string }[] = [];

  // A few at a time: through the connector each note is a download.
  for (let i = 0; i < found.notes.length; i += 6) {
    await Promise.all(
      found.notes.slice(i, i + 6).map(async ({ ref, modified: day, read }) => {
        const path = matterFolder(ref);
        modified.set(path, day);
        try {
          const note = parseNote(await read());
          if (note.error) return problems.push({ path, problems: [`front matter can't be read: ${note.error}`] });
          if (!note.hasFrontMatter) return notMigrated.push({ path, entity: ref.entity, matter: ref.matter });
          const bad = validateMatter(note.data);
          const r = row(ref, note, now);
          if (bad.length) problems.push({ path, title: r.title, problems: bad });
          rows.push(r);
        } catch (e) {
          problems.push({ path, problems: [`can't be read: ${msg(e)}`] });
        }
      }),
    );
  }
  rows.sort(byDue);
  problems.sort((a, b) => a.path.localeCompare(b.path));
  notMigrated.sort((a, b) => a.path.localeCompare(b.path));

  const index = opts.writeIndex ? await writeIndexes(rows, problems, notMigrated) : undefined;

  const mine = <T extends { path: string }>(list: T[]) => (opts.entity ? list.filter((x) => wanted(x.path.split("/")[1], opts.entity)) : list);
  const shown = mine(rows);
  const counts = Object.fromEntries(MATTER_STATUS.map((s) => [s, shown.filter((r) => r.matter_status === s).length]));
  const toPay = shown.filter((r) => r.payment === "unpaid" || r.payment === "prepared");
  const total = Math.round(toPay.reduce((sum, r) => sum + (r.amount ?? 0), 0) * 100) / 100;

  return {
    today: now,
    counts,
    matters: shown.filter((r) => r.matter_status && (opts.include === "all" || r.matter_status === "open" || r.matter_status === "waiting")),
    questions: shown.filter((r) => r.question).map((r, i) => ({ n: i + 1, path: r.path, title: r.title, question: r.question })),
    toPay: {
      total,
      items: toPay.map(({ path, entity, title, amount, payment, due, daysLeft }) => ({ path, entity, title, amount, payment, due, daysLeft })),
    },
    problems: mine(problems),
    notMigrated: mine(notMigrated).map((n) => n.path),
    withoutNote: mine(found.withoutNote.map((path) => ({ path }))).map((n) => n.path),
    ...(opts.changedSince
      ? { changed: shown.filter((r) => (modified.get(r.path) ?? "") >= opts.changedSince!).map(({ path, title, matter_status }) => ({ path, title, matter_status })) }
      : {}),
    ...(index ? { index } : {}),
  };
}

// ---------------------------------------------------------------- index.md

/** A relative link target: every part percent-encoded, brackets too. */
const linkTarget = (...parts: string[]) =>
  parts.map((p) => encodeURIComponent(p).replace(/\(/g, "%28").replace(/\)/g, "%29")).join("/");
const linkText = (s: string) => oneLine(s).replace(/[\\[\]]/g, "\\$&");

type IndexEntry = { entity: string; matter: string; title: string; description?: string; section: string };

const SECTIONS = ["Open", "Waiting", "Info", "Needs fixing", "Not migrated", "Closed"];
const SECTION_OF: Record<string, string> = { open: "Open", waiting: "Waiting", info: "Info", closed: "Closed" };

function sections(entries: IndexEntry[], link: (e: IndexEntry) => string, withEntity: boolean): string[] {
  return SECTIONS.flatMap((section) => {
    const list = entries.filter((e) => e.section === section);
    if (!list.length) return [];
    const bullets = list.map((e) => {
      const title = withEntity ? `${e.entity}: ${e.title}` : e.title;
      return `* [${linkText(title)}](${link(e)})${e.description ? ` - ${oneLine(e.description)}` : ""}`;
    });
    return [`# ${section}\n\n${bullets.join("\n")}`];
  });
}

async function writeIndexes(rows: Row[], problems: { path: string; title?: string }[], notMigrated: { path: string }[]) {
  const invalid = new Set(problems.map((p) => p.path));
  const entry = (path: string, title: string | undefined, section: string, description?: string): IndexEntry => {
    const [, entity, , matter] = path.split("/");
    return { entity, matter, title: title ?? matter, description, section };
  };
  const listed = new Set(rows.map((r) => r.path));
  const entries = [
    // rows are sorted by date already
    ...rows.map((r) => entry(r.path, r.title, (!invalid.has(r.path) && SECTION_OF[r.matter_status ?? ""]) || "Needs fixing", r.description)),
    // unreadable notes; a failed folder listing has no matter to link to
    ...problems.filter((p) => !listed.has(p.path) && p.path.split("/").length === 4).map((p) => entry(p.path, p.title, "Needs fixing")),
    ...notMigrated.map((n) => entry(n.path, undefined, "Not migrated")),
  ];
  const entities = [...new Set(entries.map((e) => e.entity))].sort((a, b) => a.localeCompare(b));

  const written: string[] = [];
  const unchanged: string[] = [];
  const skipped: { path: string; reason: string }[] = [];
  const put = async (path: string, content: string) => {
    try {
      const old = await readMaybe(path);
      if (old === content) return unchanged.push(path);
      if (old !== undefined && !old.split(/\r?\n/).includes(GENERATED_MARKER)) {
        return skipped.push({ path, reason: "exists and was not generated by the assistant, so it was left alone" });
      }
      await drive.notesWrite(path, content);
      written.push(path);
    } catch (e) {
      skipped.push({ path, reason: msg(e) });
    }
  };

  const links = entities.map((e) => `* [${linkText(e)}](${linkTarget("Entities", e, "index.md")})`);
  await put(
    "index.md",
    [
      `---\nokf_version: "0.2"\n---`,
      GENERATED_MARKER,
      ...sections(entries, (e) => linkTarget("Entities", e.entity, "Matters", e.matter, "notes.md"), true),
      ...(links.length ? [`# Entities\n\n${links.join("\n")}`] : []),
    ].join("\n\n") + "\n",
  );
  for (const entity of entities) {
    const own = entries.filter((e) => e.entity === entity);
    await put(`Entities/${entity}/index.md`, [GENERATED_MARKER, ...sections(own, (e) => linkTarget("Matters", e.matter, "notes.md"), false)].join("\n\n") + "\n");
  }
  return { written, unchanged, skipped };
}

// ---------------------------------------------------------------- update and close

// Parallel calls in one session must not overwrite each other between read and write.
let queue: Promise<unknown> = Promise.resolve();
function inTurn<T>(fn: () => Promise<T>): Promise<T> {
  const next = queue.then(fn, fn);
  queue = next.catch(() => {});
  return next;
}

/** Replace passages of a note. All or nothing; the fields at the top are not for this. */
export async function notesEdit(path: string, edits: Array<{ old: string; new: string }>) {
  if (!/\.md$/i.test(path)) throw new Error(`Not a note: "${path}" doesn't end in .md. Nothing was written.`);
  return inTurn(async () => {
    const before = await readMaybe(path);
    if (before === undefined) throw new Error(`There is no note at ${path}. Create it with notes_write or, for a matter, matter_update.`);
    if (before.includes(GENERATED_MARKER)) throw new Error(`${path} is generated by matters_overview; changes there would be lost. Change the matter's note instead. Nothing was written.`);
    let text = before;
    edits.forEach((e, i) => {
      const n = text.split(e.old).length - 1;
      if (n !== 1)
        throw new Error(
          `Nothing was written: the passage of edit ${i + 1} ("${oneLine(e.old).slice(0, 80)}") ${n ? `occurs ${n} times in ${path}. Give more of the text around it` : `is not in ${path}. Read the note again and copy the passage exactly`}.`,
        );
      text = text.replace(e.old, () => e.new);
    });
    if (text === before) return { path, status: "unchanged" };
    if (frontOf(text) !== frontOf(before)) throw new Error(`Nothing was written: this would change the fields at the top of ${path}. Use matter_update for those (relations too).`);
    return { ...(await drive.notesWrite(path, text)), edits: edits.length };
  });
}

/** The matter folder of a path to the folder or to its notes.md. */
export function matterOf(path: string): MatterRef {
  const parts = path.split("/").map((s) => s.trim()).filter(Boolean);
  if (parts.length === 5 && parts[4] === "notes.md") parts.pop();
  if (parts.length !== 4) throw new Error(`Not a matter folder: "${path}". It looks like "Entities/Anna Muster/Matters/AOK".`);
  return matterRef(parts.join("/"));
}

/** The text of a note the tools may change. */
function changeable(text: string, path: string) {
  const note = parseNote(text);
  if (note.error) throw new Error(`The front matter of ${path} can't be read, so nothing was changed. Fix it first (notes_read, notes_write): ${note.error}`);
  if (!note.hasFrontMatter) throw new Error(`${path} has no front matter (a note from before the matter fields). Run the migration of old notes first; nothing was changed.`);
  return note;
}

function checkFields(content: string, path: string) {
  const data = parseNote(content).data;
  const problems = validateMatter(data);
  if (problems.length) throw new Error(`Nothing was written: ${path} would be invalid.\n- ${problems.join("\n- ")}`);
  return data;
}

async function appendLog(ref: MatterRef, date: string, text: string): Promise<{ log: string } | { logError: string }> {
  const path = logPath(ref);
  try {
    await drive.notesWrite(path, addLogEntries((await readMaybe(path)) ?? "", [{ date, text }]));
    return { log: `entry added to ${path}` };
  } catch (e) {
    return { logError: `The note WAS written, but the log entry FAILED (${path}): ${msg(e)}. Don't repeat the change; add only the log entry.` };
  }
}

async function entityExists(entity: string): Promise<boolean> {
  const hit = onDisk((root) => {
    const dir = local.inside(root, "Entities", entity);
    return existsSync(dir) && statSync(dir).isDirectory();
  });
  if (hit) return hit.value;
  try {
    await drive.resolveFolder(`Entities/${entity}`, false);
    return true;
  } catch (e) {
    if (/^Folder not found/.test(msg(e))) return false;
    throw e;
  }
}

const FIELD_ORDER = ["type", "title", "description", "entity", "matter_status", "next_action", "turn", "due", "deadline", "amount", "payment", "question", "checked", "tags", "verified"];

export type DocumentInput = { file: string; quotes?: string[] };

/**
 * A document in the user's own folder structure ("Documents/…"): its name and a link to it from
 * the matter's folder. Undefined for any other path.
 */
function ownDocument(ref: { folder: string } | MatterRef, given: string): { name: string; target: string } | undefined {
  const file = documentsPath(given);
  if (!file) return undefined;
  const name = basename(file);
  const there = existsSync(file) && statSync(file).isFile() && readdirSync(dirname(file)).some((n) => n.normalize() === name.normalize());
  if (!there) throw new Error(`There is no file ${file} ("${given}"). File it there first. Nothing was written.`);
  // Below the same cloud folder the link also works on another Mac; to another cloud only the full path leads.
  const ld = local.localDrive();
  const folder = "folder" in ref ? ref.folder : matterFolder(ref);
  const target = ld && isWithin(file, ld.myDrive) ? linkTarget(...relative(join(ld.assistant, folder), file).split("/")) : pathToFileURL(file).href.replace(/\(/g, "%28").replace(/\)/g, "%29");
  return { name, target };
}

/**
 * Check the documents of an update before anything is written: they exist, and what was
 * quoted from them is in their text. Text that isn't stored yet can't be checked; that is reported.
 */
async function checkDocuments(ref: MatterRef, documents: DocumentInput[], amount: unknown) {
  const folder = matterFolder(ref);
  const links: LinkedDocument[] = [];
  const texts: string[] = [];
  const notChecked: string[] = [];
  const notStored: string[] = [];
  const wrong: string[] = [];
  const store = documents.length ? liveStore() : null;
  if (store) await sync(store);
  for (const d of documents) {
    const outside = ownDocument(ref, d.file);
    if (outside) {
      links.push({ name: outside.name, link: `[${linkText(outside.name)}](${outside.target})` });
      if (d.quotes?.length || typeof amount === "number") notStored.push(outside.name);
      continue;
    }
    const parts = await fileIn(folder, d.file.startsWith(`${folder}/`) ? d.file.slice(folder.length + 1) : d.file);
    if (!parts) throw new Error(`There is no file "${d.file}" in ${folder}. File it there first, then give its name as it is in that folder. Nothing was written.`);
    const name = parts.at(-1)!;
    links.push({ name, link: `[${linkText(name)}](${linkTarget(...parts)})` });
    const text = store ? textOf(store, `${store.roots[0].replace(/\/Entities$/, "")}/${folder}/${parts.join("/")}`) : undefined;
    if (!text?.trim()) {
      if (d.quotes?.length || typeof amount === "number") notChecked.push(name);
      continue;
    }
    texts.push(text);
    for (const q of d.quotes ?? []) {
      if (!quoteLongEnough(q)) wrong.push(`"${q}" is too short to check (at least ${MIN_QUOTE} letters or digits)`);
      else if (!quoteIn(text, q)) wrong.push(`"${oneLine(q).slice(0, 120)}" is not in the text of ${name}`);
    }
  }
  if (wrong.length) {
    throw new Error(`Nothing was written: what was quoted can't be confirmed.\n- ${wrong.join("\n- ")}\nRead the document again (drive_read_text) and correct the quote and the value taken from it. Don't just leave the quote out.`);
  }
  const amountMissing = typeof amount === "number" && texts.length > 0 && !notChecked.length && !notStored.length && !texts.some((t) => amountIn(t, amount));
  return {
    links,
    report: {
      ...(notChecked.length ? { notChecked: `No stored text yet, so quotes and amount were not checked: ${notChecked.join(", ")}` } : {}),
      ...(notStored.length ? { compareYourself: `In the user's own folders, so quotes and amount were not checked. Compare them with the document yourself: ${notStored.join(", ")}` } : {}),
      ...(amountMissing ? { warning: `The amount ${(amount as number).toFixed(2)} is not in the text of the given documents. Check it against the document; if it is right (a sum, or misread text), leave it and say where it comes from in the log.` } : {}),
    },
  };
}

// ---------------------------------------------------------------- relations

export type RelationInput = {
  type: RelationType;
  to: string;
  kind?: "Organisation" | "Person";
  aliases?: string[];
  until?: string;
  file?: string;
  quote?: string;
  answer?: "yes" | "no";
};

type Named = { path: string; names: string[] };

/** The notes a relation can point to by name: entities' profiles and Parties/, with their spellings. */
async function namedNotes(): Promise<Named[]> {
  const fromText = (path: string, name: string, text: string): Named => {
    const { data } = parseNote(text);
    return { path, names: [name, ...spellings(str(data.title) ?? name), ...(Array.isArray(data.aliases) ? data.aliases.map(String) : [])] };
  };
  const hit = onDisk((root) => {
    const list = (dir: string) => (existsSync(join(root, dir)) ? local.listDir(join(root, dir)) : []);
    const entities = list("Entities").filter((e) => e.kind === "folder").map((e) => ({ path: `Entities/${e.name}/profile.md`, name: e.name }));
    const parties = list("Parties").filter((e) => e.name.endsWith(".md") && e.name !== "index.md").map((e) => ({ path: `Parties/${e.name}`, name: e.name.slice(0, -3) }));
    return [...entities, ...parties].filter((n) => existsSync(join(root, n.path))).map((n) => fromText(n.path, n.name, local.readText(join(root, n.path)).content));
  });
  if (hit) return hit.value;
  const list = async (dir: string) => {
    try {
      return await drive.notesList(dir);
    } catch (e) {
      if (/^Folder not found/.test(msg(e))) return [];
      throw e;
    }
  };
  return [
    ...(await list("Entities")).filter((e) => e.kind === "folder").map((e) => ({ path: `Entities/${e.name}/profile.md`, names: [e.name] })),
    ...(await list("Parties")).filter((e) => e.name.endsWith(".md")).map((e) => ({ path: `Parties/${e.name}`, names: [e.name.slice(0, -3)] })),
  ];
}

/** What `to` is: a matter, an entity or a party with a note (as a link), else the name itself. */
async function relationTarget(to: string, named: Named[]): Promise<string> {
  const given = (linkedPath(to) ?? to).normalize().trim().replace(/\/+$/, "");
  const matter = /^(Entities\/[^/]+\/Matters\/[^/]+)(\/notes\.md)?$/.exec(given)?.[1];
  if (matter) {
    const path = `${matter}/notes.md`;
    if ((await readMaybe(path)) === undefined) throw new Error(`There is no note at ${path}. Nothing was written.`);
    return rootLink(path);
  }
  const same = (a: string) => a.normalize().toLowerCase() === given.toLowerCase();
  const note = named.find((n) => same(n.path) || same(n.path.replace(/\/profile\.md$|\.md$/, "")) || n.names.some(same));
  if (note) return rootLink(note.path);
  if (given.includes("/") && /^(\/|Entities\/|Parties\/)/.test(to)) throw new Error(`There is no note at ${given}. Give the organisation's or person's name, or a matter folder. Nothing was written.`);
  return oneLine(given);
}

/** The stored text of a filed document, by its path from the assistant folder. */
async function documentText(path: string): Promise<string | undefined> {
  const store = liveStore();
  if (!store) return undefined;
  await sync(store);
  return textOf(store, `${store.roots[0].replace(/\/Entities$/, "")}/${path}`)?.trim() || undefined;
}

/**
 * Work out the relations for the note at `path`, before anything is written. With a quote that is
 * in the document the relation is stated; with the user's answer confirmed or rejected; else proposed.
 */
async function prepareRelations(path: string, inputs: RelationInput[], onlyDocument?: string) {
  if (!inputs.length) return undefined;
  const named = await namedNotes();
  const folder = path.slice(0, path.lastIndexOf("/"));
  const key = (to: string) => {
    const at = linkedPath(to)?.toLowerCase();
    if (at) return at;
    const name = to.normalize().toLowerCase();
    return (named.find((n) => n.names.some((x) => x.normalize().toLowerCase() === name))?.path ?? name).toLowerCase();
  };
  const relations: NoteRelation[] = [];
  const notChecked: string[] = [];
  for (const r of inputs) {
    const to = await relationTarget(r.to, named);
    const what = `${r.type} → ${linkedPath(to) ?? to}`;
    if (linkedPath(to) === path.normalize()) throw new Error(`${what}: a note can't have a relation to itself. Nothing was written.`);
    if (r.until && !isUntil(r.until)) throw new Error(`${what}: until must be a day (2026-12-31), a year or unknown. Nothing was written.`);
    let status: NoteRelation["status"] = "proposed";
    let source: string | undefined;
    const file = r.file ?? (r.quote ? onlyDocument : undefined);
    if (r.quote && !file) throw new Error(`${what}: say in \`file\` which document the quote is from. Nothing was written.`);
    const outside = file ? ownDocument({ folder }, file) : undefined;
    if (outside) {
      source = outside.target;
      if (r.quote) notChecked.push(what);
    } else if (file) {
      const own = !file.startsWith("Entities/") || file.startsWith(`${folder}/`);
      const at = own ? folder : file.slice(0, file.lastIndexOf("/"));
      const parts = await fileIn(at, own && file.startsWith(`${folder}/`) ? file.slice(folder.length + 1) : own ? file : file.slice(at.length + 1));
      if (!parts) throw new Error(`${what}: there is no file "${file}"${own ? ` in ${folder}` : ""}. Nothing was written.`);
      source = own ? linkTarget(...parts) : rootLink(`${at}/${parts.join("/")}`);
      if (r.quote) {
        if (!quoteLongEnough(r.quote)) throw new Error(`${what}: "${r.quote}" is too short to check. Nothing was written.`);
        const text = await documentText(`${at}/${parts.join("/")}`);
        if (!text) notChecked.push(what);
        else if (quoteIn(text, r.quote)) status = "stated";
        else throw new Error(`${what}: "${oneLine(r.quote).slice(0, 120)}" is not in the text of ${parts.at(-1)}. Read the document again. Nothing was written.`);
      }
    }
    if (r.answer) status = r.answer === "yes" ? "confirmed" : "rejected";
    relations.push({
      type: r.type,
      to,
      ...(!to.startsWith("/") && r.kind === "Person" ? { kind: "Person" as const } : {}),
      ...(!to.startsWith("/") && r.aliases?.length ? { aliases: r.aliases } : {}),
      ...(r.until ? { until: r.until } : {}),
      status,
      ...(source ? { source } : {}),
      ...(r.quote ? { quote: oneLine(r.quote) } : {}),
      ...(r.answer ? { by: "human:user", at: new Date().toISOString().replace(/\.\d+Z$/, "Z") } : {}),
    });
  }
  const results: Record<string, string> = {};
  return {
    apply(note: string): string {
      for (const r of relations) {
        const put = putRelation(note, r, key);
        note = put.note;
        const why = put.result === "rejected before" ? "not written: the user said no to this before" : put.result === "kept" ? "nothing new: known already" : `${put.result} (${r.status})`;
        results[`${r.type} → ${linkedPath(r.to) ?? r.to}`] = why;
      }
      return note;
    },
    report: { relations: results, ...(notChecked.length ? { relationsNotChecked: `No stored text yet, so only proposed: ${notChecked.join(", ")}` } : {}) },
  };
}

/** For an entity's profile or a note in Parties/: only its relations. */
async function updateOtherRelations(path: string, inputs: RelationInput[]) {
  return inTurn(async () => {
    const old = await readMaybe(path);
    const party = /^Parties\/(.+)\.md$/.exec(path)?.[1];
    if (old === undefined && !party) throw new Error(`There is no note at ${path}. Nothing was written.`);
    const before = old ?? partyNote({ name: party! });
    if (noteRelations(changeable(before, path).data).problems.some((p) => p.includes("not a list"))) throw new Error(`The relations in ${path} can't be read; nothing was changed.`);
    const prepared = (await prepareRelations(path, inputs))!;
    const text = prepared.apply(before);
    if (text !== old) await drive.notesWrite(path, text);
    return { path, status: old === undefined ? "created" : text === old ? "unchanged" : "updated", ...prepared.report };
  });
}

/** An entity's or party's note, if the path names one rather than a matter. */
function otherNote(path: string): string | undefined {
  const parts = path.split("/").map((s) => s.trim()).filter(Boolean);
  if (parts.some((p) => p === "." || p === "..")) return undefined;
  if (parts[0] === "Entities" && (parts.length === 2 || (parts.length === 3 && parts[2] === "profile.md"))) return `Entities/${parts[1]}/profile.md`;
  if (parts[0] === "Parties" && parts.length === 2) return `Parties/${parts[1].replace(/\.md$/, "")}.md`;
  return undefined;
}

type UpdateArgs = Parameters<typeof matterUpdate>[0];

/** The tool: a matter, or only the relations of an entity or party. */
export async function noteUpdate(args: UpdateArgs) {
  const other = args.relations?.length ? otherNote(args.path) : undefined;
  if (!other) return matterUpdate(args);
  if (args.fields || args.log || args.documents?.length) throw new Error(`${other} is not a matter: only relations can be set there. Nothing was written.`);
  return updateOtherRelations(other, args.relations!);
}

export async function matterUpdate(args: { path: string; fields?: Record<string, unknown>; log?: string; logDate?: string; documents?: DocumentInput[]; relations?: RelationInput[] }) {
  const ref = matterOf(args.path);
  const path = notePath(ref);
  const logDate = args.logDate ?? today();
  const documents = args.documents ?? [];
  if ((args.log !== undefined || documents.length) && !isDate(logDate)) throw new Error(`logDate must be a date like 2026-12-31 (is "${logDate}"). Nothing was written.`);
  const changes: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(args.fields ?? {})) if (v !== undefined) changes[k] = v === "" ? null : v;
  if (changes.matter_status === "closed") throw new Error("matter_update doesn't close matters: use matter_close, which needs evidence. Nothing was written.");
  if ("type" in changes) throw new Error("type can't be changed. Nothing was written.");

  return inTurn(async () => {
    const { links, report } = await checkDocuments(ref, documents, changes.amount);
    let text = await readMaybe(path);
    const created = text === undefined;
    if (created) {
      const title = str(changes.title);
      if (!title || !str(changes.matter_status)) throw new Error(`There is no note at ${path}. To create the matter, give fields.title and fields.matter_status.`);
      if (!(await entityExists(ref.entity))) throw new Error(`There is no entity folder "Entities/${ref.entity}". Check the name (notes_list 'Entities'). Nothing was written.`);
      const all: Record<string, unknown> = { type: "Matter", entity: ref.entity, checked: today(), ...changes };
      const ordered = Object.fromEntries(FIELD_ORDER.filter((k) => all[k] !== undefined).map((k) => [k, all[k]]));
      text = updateFrontMatter(`# ${oneLine(title)}\n`, ordered);
    } else {
      changeable(text!, path);
      text = markOldStatus(updateFrontMatter(text!, changes));
    }
    const related = await prepareRelations(path, args.relations ?? [], documents.length === 1 ? documents[0].file : undefined);
    if (related) text = related.apply(text);
    const { [RELATIONS_KEY]: _relations, ...fields } = checkFields(text, path);
    await drive.notesWrite(path, text);
    const entry = links.length ? withLinks(args.log ?? "", links) : args.log?.trim();
    const logged = entry ? await appendLog(ref, logDate, entry) : {};
    return { path: matterFolder(ref), status: created ? "created" : "updated", fields, ...logged, ...report, ...related?.report };
  });
}

export type Evidence = { kind: "bank" | "document" | "user"; detail: string };

/** The parts of a document's path below `folder`, or null if there is no such file. */
async function fileIn(folder: string, detail: string): Promise<string[] | null> {
  const parts = detail.split("/").map((s) => s.trim()).filter(Boolean);
  const name = parts.at(-1);
  if (!name || parts.some((p) => p === "." || p === "..") || /^(notes|log|index)\.md$/i.test(name)) return null;
  const hit = onDisk((root) => {
    const file = local.inside(root, ...folder.split("/"), ...parts);
    // Exact spelling: the Mac's file system ignores case, links don't.
    return existsSync(file) && statSync(file).isFile() && readdirSync(join(file, "..")).some((n) => n.normalize() === name.normalize());
  });
  let found = hit?.value;
  if (!hit) {
    try {
      const list = await drive.notesList([folder, ...parts.slice(0, -1)].join("/"));
      found = list.some((f) => f.name === name && f.kind === "file");
    } catch (e) {
      if (!/^Folder not found/.test(msg(e))) throw e;
    }
  }
  return found ? parts : null;
}

/** Check that the named file is in the matter folder; returns its path below it. */
async function evidenceFile(ref: MatterRef, detail: string): Promise<string> {
  if (ownDocument(ref, detail)) return detail;
  const parts = await fileIn(matterFolder(ref), detail);
  if (!parts) throw new Error(`There is no file "${detail}" in ${matterFolder(ref)}, so the matter was not closed. Give the file's name as it is in that folder.`);
  return parts.join("/");
}

export async function matterClose(args: { path: string; evidence: Evidence; log?: string }) {
  const ref = matterOf(args.path);
  const path = notePath(ref);
  const { kind } = args.evidence;
  const detail = oneLine(args.evidence.detail);
  if (!detail) throw new Error("evidence.detail is empty: give the transaction, the file name or what the user said.");

  return inTurn(async () => {
    const file = kind === "document" ? await evidenceFile(ref, detail) : undefined;
    const old = await readMaybe(path);
    if (old === undefined) throw new Error(`There is no note at ${path}.`);
    const note = changeable(old, path);
    if (note.data.matter_status === "closed") throw new Error(`${matterFolder(ref)} is closed already; nothing was changed.`);
    const before = note.data.verified;
    const paid = kind !== "document" && (note.data.payment === "unpaid" || note.data.payment === "prepared");
    const text = updateFrontMatter(markOldStatus(old), {
      matter_status: "closed",
      next_action: null,
      turn: null,
      due: null,
      deadline: null,
      question: null,
      payment: paid ? "paid" : undefined,
      checked: today(),
      verified: [
        ...(Array.isArray(before) ? before : before ? [before] : []),
        { by: kind === "user" ? "human:user" : "process:admin-assistant", at: new Date().toISOString().replace(/\.\d+Z$/, "Z") },
      ],
    });
    const fields = checkFields(text, path);
    await drive.notesWrite(path, text);
    const proof =
      kind === "bank" ? `bank transaction ${detail}` : kind === "user" ? `the user said: "${detail}"` : `document [${linkText(file!)}](${linkTarget(...file!.split("/"))})`;
    const extra = args.log?.trim() ? `${oneLine(args.log).replace(/[.]?$/, ".")} ` : "";
    const logged = await appendLog(ref, today(), `${extra}Closed. Evidence: ${proof}.`);
    const stillUnpaid = fields.payment === "unpaid" || fields.payment === "prepared";
    return {
      path: matterFolder(ref),
      status: "closed",
      fields,
      ...(stillUnpaid ? { warning: `payment still says ${fields.payment}: a document doesn't prove payment. If it was paid, set payment with matter_update.` } : {}),
      ...logged,
    };
  });
}

// ---------------------------------------------------------------- after a payment

/**
 * For payment_check: what to do with the matter of a payment that was just marked paid.
 * `matter` is free text there: a matter folder, or only its name. Never throws and changes nothing.
 */
export async function matterSuggestion(matter: string, paid: { how: "bank" | "user"; date: string; detail: string; line: string }) {
  try {
    let ref: MatterRef;
    try {
      ref = matterOf(matter);
    } catch {
      const name = matter.split("/").map((s) => s.trim()).filter(Boolean).at(-1) ?? "";
      const hits = (await scan()).notes.filter((n) => wanted(n.ref.matter, name));
      if (hits.length !== 1) {
        return {
          matter,
          note: hits.length
            ? `Several matters are called "${name}": ${hits.map((h) => matterFolder(h.ref)).join(", ")}. Pick the right one, then use matter_close or matter_update.`
            : `No matter folder found for "${matter}". Find it with matters_overview, then use matter_close or matter_update.`,
        };
      }
      ref = hits[0].ref;
    }
    const path = matterFolder(ref);
    const text = await readMaybe(notePath(ref));
    if (text === undefined) return { matter: path, note: "This matter has no notes.md." };
    const note = parseNote(text);
    if (note.error || !note.hasFrontMatter) {
      return { matter: path, note: "Its notes.md has no readable matter fields (not migrated?). Add the noteLine to its History instead." };
    }
    if (note.data.matter_status === "closed") return { matter: path, note: "The matter is closed already." };
    return {
      matter: path,
      note:
        "Nothing was changed in the matter. If this payment was all that was open, call matter_close with these arguments. " +
        "Otherwise call matter_update with these, adding the next_action, turn and due that are open now.",
      matter_close: { path, evidence: { kind: paid.how, detail: paid.detail }, log: paid.line },
      matter_update: { path, fields: { payment: "paid" }, log: paid.line, logDate: paid.date },
    };
  } catch (e) {
    return { matter, note: `The matter could not be looked up (${msg(e)}). Update it with matter_close or matter_update.` };
  }
}

// ---------------------------------------------------------------- tools

const clearable = <T extends z.ZodType>(t: T) => t.nullable().optional();

const fieldsSchema = z
  .strictObject({
    title: clearable(z.string()),
    description: clearable(z.string().describe("One sentence.")),
    entity: clearable(z.string()),
    matter_status: clearable(z.enum(MATTER_STATUS).describe("open: needs next_action. waiting: the other party's turn, needs due. info: documents only. closed: only via matter_close.")),
    next_action: clearable(z.string()),
    turn: clearable(z.enum(TURN)),
    due: clearable(z.string().describe("YYYY-MM-DD; for waiting, the follow-up date.")),
    deadline: clearable(z.string().describe("YYYY-MM-DD: the last day something can still be done (cancel, object, answer), when that isn't due.")),
    amount: clearable(z.number().describe("EUR.")),
    payment: clearable(z.enum(PAYMENT)),
    question: clearable(z.string().describe("The one thing the user must answer; null once answered.")),
    checked: clearable(z.string().describe("YYYY-MM-DD: when the fields were last verified against mail, scans or the bank. Set it only after such a check.")),
    tags: clearable(z.array(z.string())),
    verified: clearable(z.array(z.object({ by: z.string(), at: z.string() }))),
  })
  .describe("Only the fields to change; null removes one.");

const pathSchema = z.string().describe("Matter folder, e.g. 'Entities/Anna Muster/Matters/AOK'.");

export function registerMatterTools(server: McpServer, run: Run) {
  server.registerTool(
    "matters_overview",
    {
      title: "Overview of matters",
      description:
        "What is open, from the fields of every matter's notes.md: matters by next date (due or deadline), numbered questions for the user, bills to pay, notes with invalid fields (problems), notes without fields (notMigrated) and matter folders without a note (withoutNote), whether documents are missing from the search (documentIndex), and documents added since this check exists that no note, log or index names (notRecorded; needs the synced folder). " +
        "A matter's `tasks` are the unticked boxes in its note, besides next_action. " +
        "Start here for any question about what is open or due.",
      inputSchema: {
        entity: z.string().optional().describe("Only this entity (folder name). Default: all."),
        include: z.enum(["active", "all"]).optional().describe("active (default): open and waiting matters. all: also info and closed."),
        changedSince: z.string().optional().describe("YYYY-MM-DD: also list the matters (closed ones too) changed on or after this day; read their log.md for what happened."),
        writeIndex: z.boolean().optional().describe("Also write the generated index.md (top and per entity)."),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    async (a) =>
      run(async () => {
        const overview = await mattersOverview(a);
        // Never at the cost of the overview.
        const documentIndex = await indexNote().catch(() => undefined);
        const unrecorded = await notRecorded(a.entity).catch((e) => ({ problem: `Could not be checked: ${msg(e)}` }));
        return { ...overview, ...(documentIndex ? { documentIndex } : {}), ...(unrecorded ? { notRecorded: unrecorded } : {}) };
      }),
  );

  server.registerTool(
    "matter_update",
    {
      title: "Update a matter",
      description:
        "Change single fields of a matter's notes.md (the body stays) and add a line to its log.md. Use it instead of notes_write for state and history. " +
        "Give the documents it is about in `documents`: they get linked, and quotes from them are checked. " +
        "Creates the matter's note when title and matter_status are given. Refuses invalid results.",
      inputSchema: {
        path: pathSchema,
        fields: fieldsSchema.optional(),
        log: z.string().optional().describe("What happened, one entry for log.md."),
        logDate: z.string().optional().describe("YYYY-MM-DD of the log entry. Default: today."),
        documents: z
          .array(
            z.object({
              file: z.string().describe("File name as it is in the matter folder (or 'Subfolder/name.pdf')."),
              quotes: z.array(z.string()).optional().describe("The exact words the reference numbers, amounts and dates were taken from, one line each. Checked against the document's text; a quote that isn't there stops the update."),
            }),
          )
          .optional()
          .describe("The documents this update is about, already filed in the matter folder (or in the user's own folders: 'Documents/…'). They are linked in the log entry."),
        relations: z
          .array(
            z.object({
              type: z.enum(TYPE_NAMES).describe(`Read as "this matter … to": ${TYPE_NAMES.map((t) => `${t} (${RELATION_TYPES[t]})`).join(", ")}.`),
              to: z.string().min(2).describe("The organisation's or person's name, an entity's name, or a matter folder."),
              kind: z.enum(["Organisation", "Person"]).optional().describe("Person if `to` is one."),
              aliases: z.array(z.string()).optional().describe("Other spellings of a name that has no note of its own."),
              until: z.string().optional().describe("Only if it is over: YYYY-MM-DD, a year, or unknown."),
              file: z.string().optional().describe("The document that says so: a file name in this folder or 'Entities/…/name.pdf'."),
              quote: z.string().optional().describe("Its exact words. Found in the document's text, the relation counts as stated; without a quote it is only proposed."),
              answer: z.enum(["yes", "no"]).optional().describe("Only the user's own answer about this relation."),
            }),
          )
          .optional()
          .describe("Who and what this is connected to. For relations of a company or person themselves (shareholder, bank, contact), set path to 'Entities/Muster GmbH' or 'Parties/Stadtstrom GmbH' and give only relations."),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
    },
    async (a) => run(() => noteUpdate(a)),
  );

  server.registerTool(
    "matter_close",
    {
      title: "Close a matter",
      description:
        "Close a matter, only with evidence that nothing is open any more: a bank transaction, a document in the matter folder, or the user's own word. " +
        "Removes next_action, turn, due, deadline and question, records who confirmed and logs the evidence.",
      inputSchema: {
        path: pathSchema,
        evidence: z.object({
          kind: z.enum(["bank", "document", "user"]),
          detail: z.string().describe("bank: transaction id or booking text. document: file name in the matter folder. user: what the user said."),
        }),
        log: z.string().optional().describe("Extra text for the log entry."),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
    },
    async (a) => run(() => matterClose(a)),
  );
}
