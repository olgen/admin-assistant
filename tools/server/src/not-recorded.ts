// "Not recorded yet" (docs/design-indexing.md, section 4): documents that were added since
// this check exists and that no note, log or index names. The hook record-filed.mjs covers
// what a session files itself; this finds the rest, e.g. a PDF the user dropped in with Finder.
//
// File dates don't say when something was added: they stay as they are when a file is moved
// or copied. So the first run lists what is there, and everything else counts as added since.

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { build, type BuildOptions } from "../../graph/build.ts";
import { liveOptions } from "../../graph/live.ts";
import { entityDocuments, withDb } from "../../graph/queries.ts";
import { localDrive } from "./local.ts";
import { today } from "./matters.ts";
import { STATE_DIR } from "./store.ts";
import { driveIds } from "./text-store.ts";

/** The same kinds as in the hook record-filed.mjs; no bank history (CSV), no lock files of Word. */
const isDocument = (path: string) => /\.(pdf|docx?|jpe?g|png|heic|xlsx?|eml)$/i.test(path) && !basename(path).startsWith("~$");
const SHOWN = 20;

/** What was there at the first run: path below the assistant folder → Drive ID, null if it had none. */
type Before = { since: string; documents: Record<string, string | null> };
/** By assistant folder, so that another Google account gets a list of its own. */
type BeforeFile = Record<string, Before>;

export type NotRecorded = { count: number; since: string; documents: string[] };
export type CheckOptions = {
  graph: BuildOptions;
  /** Where the list of the first run is kept. */
  file: string;
  /** Drive IDs by path below the assistant folder. */
  ids: (paths: string[]) => Promise<Map<string, string>>;
};

function readBefore(file: string): BeforeFile {
  if (!existsSync(file)) return {};
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch (e) {
    // Starting over on its own would silently drop what is still unrecorded.
    throw new Error(`${file} can't be read (${(e as Error).message}). If it is deleted, the check starts over with what is there then.`);
  }
}

/** Reads the notes and the names of the files; opens no document. */
export async function checkRecorded(opts: CheckOptions, entity?: string): Promise<NotRecorded | undefined> {
  build(opts.graph);
  const all = withDb(opts.graph.db, entityDocuments);
  const lists = readBefore(opts.file);
  const before = lists[opts.graph.root];
  if (!before) {
    const ids = await opts.ids(all.map((d) => d.path));
    lists[opts.graph.root] = { since: today(), documents: Object.fromEntries(all.map((d) => [d.path, ids.get(d.path) ?? null])) };
    mkdirSync(dirname(opts.file), { recursive: true, mode: 0o700 });
    const tmp = `${opts.file}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify(lists), { mode: 0o600 });
    renameSync(tmp, opts.file);
    return undefined;
  }

  const open = all.filter((d) => !d.recorded && isDocument(d.path) && (!entity || d.entity.toLowerCase() === entity.toLowerCase()));
  if (!open.length) return undefined;
  const ids = await opts.ids(open.map((d) => d.path));
  const oldIds = new Set(Object.values(before.documents));
  const wasThere = (path: string) => {
    const id = ids.get(path);
    if (id && oldIds.has(id)) return true; // also after it was moved or renamed
    if (!Object.hasOwn(before.documents, path)) return false;
    // Another ID at an old path is another file: a new "Scan.pdf" where one was before.
    return !id || before.documents[path] === null;
  };
  const added = open.filter((d) => !wasThere(d.path)).map((d) => d.path);
  return added.length ? { count: added.length, since: before.since, documents: added.slice(0, SHOWN) } : undefined;
}

/** For the overview: undefined if everything is recorded, on the first run, or without the synced folder. */
export async function notRecorded(entity?: string): Promise<NotRecorded | undefined> {
  const drive = localDrive();
  if (!drive) return undefined;
  const ids = (paths: string[]) => driveIds({ myDrive: drive.assistant }, paths.map((p) => ({ path: p, real: p })));
  return checkRecorded({ graph: liveOptions(), file: join(STATE_DIR, "documents-before.json"), ids }, entity);
}
