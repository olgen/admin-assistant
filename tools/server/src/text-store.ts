// The text of the user's documents, kept on this Mac (docs/design-indexing.md, section 3).
//
// Text belongs to a checksum (SHA-256 of the file's content); a path points to a checksum.
// So a file keeps its text when it is moved, renamed or copied. Most files are online only,
// and computing a checksum downloads them. It is therefore done only for files whose size or
// date changed, and a moved file is recognised by its Drive ID.
//
// Everything here can be rebuilt from Drive: deleting ~/.admin-assistant/text loses nothing but time.

import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, createReadStream, existsSync, lstatSync, mkdirSync, readdirSync, statSync } from "node:fs";
import { dirname, extname, join } from "node:path";
import { pipeline } from "node:stream/promises";
import { promisify } from "node:util";
import type { DatabaseSync } from "node:sqlite";
import { nfc, squash } from "../../graph/extract.ts";
import { openDatabase } from "../../graph/sqlite.ts";
import { localDrive, localPathOf } from "./local.ts";
import { googleReadsDocuments } from "./places.ts";
import { STATE_DIR, readConfig } from "./store.ts";

const KINDS = new Set([".pdf", ".doc", ".docx", ".jpg", ".jpeg", ".png"]);
const DAY = 86_400_000;

const SCHEMA = `
create table if not exists files (
  path text primary key,     -- below "My Drive"
  drive_id text,
  size integer not null,
  modified integer not null, -- ms
  checksum text,             -- null until the text is there
  state text,                -- null: not tried yet; pending: Drive is still syncing; failed
  detail text,
  tried_at text
);
create index if not exists files_id on files (drive_id);
create index if not exists files_checksum on files (checksum);
create table if not exists texts (
  id integer primary key,
  checksum text not null unique,
  text text not null,        -- empty: Google found no text
  squashed text not null,    -- letters and digits only, to find a number however it is spaced
  fetched_at text not null
);
create virtual table if not exists text_search using fts5(text, content = 'texts', content_rowid = 'id', tokenize = 'trigram');
create trigger if not exists texts_in after insert on texts begin insert into text_search(rowid, text) values (new.id, new.text); end;
create trigger if not exists texts_out after delete on texts begin insert into text_search(text_search, rowid, text) values ('delete', old.id, old.text); end;
`;

export type StoreOptions = {
  /** The synced "My Drive" folder. */
  myDrive: string;
  /** Folders to read, below "My Drive". */
  roots: string[];
  /** Folders to leave out, below "My Drive". */
  exclude?: string[];
  db: string;
  /** How to read Drive IDs; tests pass their own. */
  ids?: (opts: StoreOptions, files: Found[]) => Promise<Map<string, string>>;
};

/** Where text comes from. Tests pass their own. */
export type Source = {
  text: (driveId: string) => Promise<string>;
  meta: (driveId: string) => Promise<{ size?: number; modified?: number }>;
};

/** The user's own store, or null without the synced folder or if Google can't read what is in it. */
export function liveStore(): StoreOptions | null {
  // The text comes from Google, with the main account's sign-in.
  const drive = googleReadsDocuments() ? localDrive() : null;
  if (!drive) return null;
  const assistant = drive.assistant.slice(drive.myDrive.length + 1);
  return {
    myDrive: drive.myDrive,
    roots: [`${assistant}/Entities`],
    exclude: (readConfig().textStoreExclude ?? []).map((f) => `${assistant}/${f}`),
    db: join(STATE_DIR, "text", "text.db"),
  };
}

export function withStore<T>(opts: StoreOptions, fn: (db: DatabaseSync) => T): T {
  const db = open(opts);
  try {
    return fn(db);
  } finally {
    db.close();
  }
}

function open(opts: StoreOptions): DatabaseSync {
  mkdirSync(dirname(opts.db), { recursive: true, mode: 0o700 });
  const isNew = !existsSync(opts.db);
  const db = openDatabase(opts.db);
  try {
    chmodSync(opts.db, 0o600);
    // Several sessions may use it at once; deleted text is overwritten, not just unlinked.
    db.exec("pragma busy_timeout = 10000; pragma secure_delete = on;" + SCHEMA);
    if (isNew) db.exec("insert into text_search(text_search, rank) values ('secure-delete', 1)");
    return db;
  } catch (e) {
    db.close();
    throw e;
  }
}

function transaction(db: DatabaseSync, fn: () => void) {
  db.exec("begin immediate");
  try {
    fn();
    db.exec("commit");
  } catch (e) {
    db.exec("rollback");
    throw e;
  }
}

// ---- The files ----

/** `path` as shown and stored (NFC); `real` as it is on disk. */
export type Found = { path: string; real: string; size: number; modified: number };
type FileRow = { path: string; drive_id: string | null; size: number; modified: number; checksum: string | null; state: string | null };

const isExcluded = (path: string, exclude: string[] = []) => exclude.some((e) => `${path}/`.startsWith(`${nfc(e).replace(/\/+$/, "")}/`));

function look(opts: StoreOptions, real: string): Found | null {
  try {
    const s = lstatSync(join(opts.myDrive, real));
    return s.isFile() ? { path: nfc(real), real, size: s.size, modified: Math.trunc(s.mtimeMs) } : null;
  } catch {
    return null;
  }
}

function walk(opts: StoreOptions): { found: Found[]; otherKinds: Record<string, number> } {
  const out: Found[] = [];
  const otherKinds: Record<string, number> = {};
  const visit = (rel: string) => {
    if (isExcluded(nfc(rel), opts.exclude)) return;
    for (const e of readdirSync(join(opts.myDrive, rel), { withFileTypes: true })) {
      if (e.name.startsWith(".") || e.name.startsWith("~$")) continue;
      const real = `${rel}/${e.name}`;
      if (e.isDirectory()) visit(real);
      else if (e.isFile() && KINDS.has(extname(e.name).toLowerCase())) {
        const f = look(opts, real);
        if (f && f.size > 0) out.push(f);
      } else if (e.isFile() && !/^\.(md|csv)$/i.test(extname(e.name))) {
        const kind = extname(e.name).toLowerCase() || "(none)";
        otherKinds[kind] = (otherKinds[kind] ?? 0) + 1;
      }
    }
  };
  for (const root of opts.roots) if (existsSync(join(opts.myDrive, root))) visit(root);
  return { found: out, otherKinds };
}

const ID_ATTRIBUTE = "com.google.drivefs.item-id#S";

/** The Drive IDs the Drive app notes on each file, by path. Reading them downloads nothing. */
export async function driveIds(opts: Pick<StoreOptions, "myDrive">, files: Pick<Found, "path" | "real">[]): Promise<Map<string, string>> {
  const ids = new Map<string, string>();
  for (let i = 0; i < files.length; i += 400) {
    const part = files.slice(i, i + 400);
    const out = await promisify(execFile)("/usr/bin/xattr", ["-pv", ID_ATTRIBUTE, ...part.map((f) => join(opts.myDrive, f.real))], { maxBuffer: 32e6 })
      // It fails if one file has no ID, but still prints the others.
      .catch((e: { stdout?: string }) => ({ stdout: e.stdout ?? "" }));
    const lines = new Map(out.stdout.split("\n").map((l) => [l.slice(0, l.lastIndexOf(": ")), l.slice(l.lastIndexOf(": ") + 2).trim()]));
    for (const f of part) {
      const id = lines.get(join(opts.myDrive, f.real));
      // A file that is not uploaded yet has no ID of Drive's form.
      if (id && /^[\w-]{20,}$/.test(id) && !id.startsWith("local")) ids.set(f.path, id);
    }
  }
  return ids;
}

const same = (a: { size: number; modified: number }, b: { size: number; modified: number }) => a.size === b.size && a.modified === b.modified;

export type SyncResult = { files: number; moved: number; todo: Found[]; otherKinds: Record<string, number> };

/**
 * Bring the list of files up to date without opening any: known files stay, moved ones are
 * recognised by their Drive ID, vanished ones go.
 * Returns the files whose text is missing, those not tried yet first, newest first.
 */
export async function sync(opts: StoreOptions): Promise<SyncResult> {
  const { found, otherKinds } = walk(opts);
  const before = withStore(opts, (db) => new Map((db.prepare("select * from files").all() as unknown as FileRow[]).map((r) => [r.path, r])));
  const ids = await (opts.ids ?? driveIds)(opts, found.filter((f) => !before.has(f.path) || !same(before.get(f.path)!, f) || !before.get(f.path)!.drive_id));
  return withStore(opts, (db) => {
    let moved = 0;
    transaction(db, () => {
      const row = db.prepare("select * from files where path = ?");
      const byId = db.prepare("select * from files where drive_id = ?");
      const put = db.prepare("insert or replace into files (path, drive_id, size, modified, checksum) values (?, ?, ?, ?, ?)");
      const drop = db.prepare("delete from files where path = ?");
      for (const f of found) {
        const old = row.get(f.path) as unknown as FileRow | undefined;
        const id = ids.get(f.path) ?? null;
        if (old && same(old, f)) {
          if (!old.drive_id && id) db.prepare("update files set drive_id = ? where path = ?").run(id, f.path);
          continue;
        }
        const twin = id ? (byId.all(id) as unknown as FileRow[]).find((r) => r.path !== f.path && same(r, f)) : undefined;
        put.run(f.path, id, f.size, f.modified, twin?.checksum ?? null);
        if (twin && !look(opts, twin.path)) {
          drop.run(twin.path);
          moved++;
        }
      }
      // Files elsewhere (scans read in the inbox) stay as long as they are there.
      const here = new Set(found.map((f) => f.path));
      for (const { path } of db.prepare("select path from files").all() as { path: string }[]) {
        if (!here.has(path) && (isExcluded(path, opts.exclude) || opts.roots.some((r) => path.startsWith(`${nfc(r)}/`)) || !look(opts, path))) drop.run(path);
      }
    });
    const open = new Map(
      (db.prepare("select path, tried_at from files where checksum is null").all() as { path: string; tried_at: string | null }[]).map((r) => [r.path, r.tried_at ?? ""]),
    );
    const todo = found.filter((f) => open.has(f.path)).sort((a, b) => open.get(a.path)!.localeCompare(open.get(b.path)!) || b.modified - a.modified);
    return { files: found.length, moved, todo, otherKinds };
  });
}

export type Missing = { path: string; state: "new" | "pending" | "failed"; detail?: string; since?: string };

/** Documents without stored text, as of the last `sync`. */
export function missing(opts: StoreOptions): Missing[] {
  return withStore(opts, (db) =>
    db.prepare("select path, state, detail, tried_at from files where checksum is null order by state, path").all().filter((r) => opts.roots.some((root) => String(r.path).startsWith(`${nfc(root)}/`))).map((r) => ({
      path: String(r.path),
      state: (r.state ?? "new") as Missing["state"],
      ...(r.detail ? { detail: String(r.detail) } : {}),
      ...(r.tried_at ? { since: String(r.tried_at) } : {}),
    })),
  );
}

// ---- Getting text ----

async function checksum(path: string): Promise<string> {
  const hash = createHash("sha256");
  await pipeline(createReadStream(path), hash);
  return hash.digest("hex");
}

type Outcome = "fetched" | "reused" | "pending";

/** Checksum of one file, then its text: the stored one, `known`, or Google's. */
async function index(opts: StoreOptions, f: Found, source: Source, known?: string): Promise<Outcome> {
  const abs = join(opts.myDrive, f.real);
  const sum = await checksum(abs);
  const now = look(opts, f.real);
  const wait = (detail: string): Outcome => {
    note(opts, f, "pending", detail);
    return "pending";
  };
  if (!now || !same(now, f)) return wait("The file changed while it was read.");
  const done = (text?: string) =>
    withStore(opts, (db) =>
      transaction(db, () => {
        if (text !== undefined) {
          const t = nfc(text);
          db.prepare("insert into texts (checksum, text, squashed, fetched_at) values (?, ?, ?, ?) on conflict do nothing").run(sum, t, squash(t).replace(/\n/g, " "), new Date().toISOString());
        }
        db.prepare("update files set checksum = ?, state = null, detail = null where path = ? and size = ? and modified = ?").run(sum, f.path, f.size, f.modified);
      }),
    );
  if (withStore(opts, (db) => db.prepare("select 1 from texts where checksum = ?").get(sum))) {
    done();
    return "reused";
  }
  const id = withStore(opts, (db) => db.prepare("select drive_id from files where path = ?").get(f.path))?.drive_id;
  if (!id) return wait("Not uploaded to Drive yet.");
  const recent = Date.now() - f.modified < 2 * DAY;
  if (recent) {
    // Drive may still have the version before the last change: another size, or an older date.
    // A later date is fine: Drive also counts changes that are not to the content.
    const m = await source.meta(String(id));
    if (m.size !== f.size || !(m.modified! >= f.modified - 2000)) return wait("Drive has another version; still syncing.");
  }
  const text = known ?? (await source.text(String(id)));
  if (recent && !text.trim()) return wait("Google has no text yet.");
  done(text);
  return "fetched";
}

function note(opts: StoreOptions, f: Found, state: "pending" | "failed", detail: string) {
  withStore(opts, (db) => db.prepare("update files set state = ?, detail = ?, tried_at = ? where path = ?").run(state, detail.slice(0, 300), new Date().toISOString(), f.path));
}

const isQuota = (message: string) => /quota|rate.?limit|too many requests|\b429\b|resource.?exhausted/i.test(message);

export type UpdateResult = {
  documents: number;
  moved: number;
  /** Text newly fetched from Google. */
  fetched: number;
  /** The same content was known already. */
  reused: number;
  /** Still syncing, tried again next time. */
  pending: number;
  failed: { path: string; error: string }[];
  /** Documents still without text. */
  left: number;
  /** Why it ended before `limit`, if it did. */
  stopped?: string;
};

/** Update the list of files and get missing text, for at most `limit` documents and about `maxMs`. */
export async function update(opts: StoreOptions, source: Source, o: { limit?: number; maxMs?: number; atOnce?: number; onProgress?: (n: number) => void } = {}): Promise<UpdateResult> {
  const started = Date.now();
  const s = await sync(opts);
  const queue = s.todo.slice(0, o.limit ?? 100);
  const result: UpdateResult = { documents: s.files, moved: s.moved, fetched: 0, reused: 0, pending: 0, failed: [], left: 0 };
  let inARow = 0;
  let n = 0;
  const worker = async () => {
    for (let f = queue.shift(); f && !result.stopped; f = queue.shift()) {
      if (o.maxMs && Date.now() - started > o.maxMs) {
        result.stopped = "time";
        return;
      }
      try {
        result[await index(opts, f, source)]++;
        inARow = 0;
      } catch (e) {
        const error = (e as Error).message;
        if (isQuota(error)) {
          // Not the document's fault: leave it as it is for the next run.
          result.stopped = `Google's limit is reached; continue tomorrow (${error.slice(0, 200)})`;
          return;
        }
        note(opts, f, "failed", error);
        result.failed.push({ path: f.path, error: error.slice(0, 200) });
        if (++inARow >= 5) result.stopped = `five documents in a row failed, last: ${error.slice(0, 200)}`;
      }
      o.onProgress?.(++n);
    }
  };
  await Promise.all(Array.from({ length: o.atOnce ?? 3 }, worker));
  withStore(opts, (db) => {
    // Text no file has any more. Only after every new file was looked at: one of them may be the vanished one under another name.
    if (!result.stopped && s.todo.length <= (o.limit ?? 100)) db.exec("delete from texts where checksum not in (select checksum from files where checksum is not null)");
    result.left = Number(db.prepare("select count(*) n from files where checksum is null").get()!.n);
  });
  return result;
}

/** The stored text of a Drive file, if its local copy is unchanged since. */
export function storedText(opts: StoreOptions, driveId: string): string | undefined {
  if (!existsSync(opts.db)) return undefined;
  return withStore(opts, (db) => {
    const rows = db.prepare("select f.path, f.size, f.modified, t.text from files f join texts t on t.checksum = f.checksum where f.drive_id = ?").all(driveId);
    for (const r of rows) {
      const now = look(opts, String(r.path));
      if (now && same(now, { size: Number(r.size), modified: Number(r.modified) })) return String(r.text);
    }
    return undefined;
  });
}

/** The stored text of a file by its path (below "My Drive"), as of the last `sync`. */
export function textOf(opts: StoreOptions, path: string): string | undefined {
  const r = withStore(opts, (db) => db.prepare("select t.text from files f join texts t on t.checksum = f.checksum where f.path = ?").get(nfc(path)));
  return r && String(r.text);
}

/** Keep a text that was just read from Drive for another reason. */
export async function remember(opts: StoreOptions, driveId: string, text: string, source: Source): Promise<void> {
  const row = existsSync(opts.db) ? withStore(opts, (db) => db.prepare("select path from files where drive_id = ?").get(driveId)) : undefined;
  // Filed in the meantime: the old path is gone, the new one is known.
  const f = (row && look(opts, String(row.path))) || look(opts, localPathOf(driveId)?.rel ?? "");
  if (!f || !KINDS.has(extname(f.real).toLowerCase()) || isExcluded(f.path, opts.exclude)) return;
  withStore(opts, (db) =>
    db
      .prepare("insert into files (path, drive_id, size, modified) values (?, ?, ?, ?) on conflict (path) do update set drive_id = excluded.drive_id, size = excluded.size, modified = excluded.modified, checksum = case when files.size = excluded.size and files.modified = excluded.modified then checksum end")
      .run(f.path, driveId, f.size, f.modified),
  );
  await index(opts, f, source, text);
}

// ---- Searching ----

export type TextHit = { path: string; excerpt: string };

function excerpt(text: string, at: number): string {
  const from = Math.max(0, at - 90);
  const cut = text.slice(from, at + 150).replace(/\s+/g, " ").trim();
  return `${from ? "…" : ""}${cut}${at + 150 < text.length ? "…" : ""}`;
}

/** Documents whose text has this number (however it is spaced) or all of these words. */
export function searchTexts(opts: StoreOptions, query: string, o: { under?: string; limit?: number } = {}): { hits: TextHit[]; more: boolean; withText: number; without: number } {
  const q = nfc(query).trim();
  const limit = o.limit ?? 20;
  return withStore(opts, (db) => {
    const number = squash(q).replace(/\n/g, "");
    const isNumber = number.replace(/\D/g, "").length >= 6;
    const words = q.split(/\s+/).filter((w) => w.length >= 3);
    const found = new Map<string, string>(); // checksum → excerpt
    if (isNumber) {
      const spaced = new RegExp(`(?<!\\d)${[...number].join("[^A-Za-z0-9]*")}(?!\\d)`, "i");
      for (const r of db.prepare("select checksum, text from texts where instr(squashed, ?)").all(number)) {
        const m = spaced.exec(String(r.text));
        if (m) found.set(String(r.checksum), excerpt(String(r.text), m.index));
      }
    }
    if (words.length) {
      const match = words.map((w) => `"${w.replace(/"/g, '""')}"`).join(" ");
      for (const r of db.prepare("select t.checksum, t.text from text_search s join texts t on t.id = s.rowid where text_search match ? order by bm25(text_search)").all(match)) {
        if (found.has(String(r.checksum))) continue;
        const text = String(r.text);
        found.set(String(r.checksum), excerpt(text, Math.max(0, text.toLowerCase().indexOf(words[0].toLowerCase()))));
      }
    }
    const paths = db.prepare("select path from files where checksum = ? order by path");
    const hits = [...found].flatMap(([sum, text]) => (paths.all(sum) as { path: string }[]).map((p) => ({ path: p.path, excerpt: text }))).filter((h) => !o.under || h.path.startsWith(`${nfc(o.under)}/`));
    const count = (where: string) => Number(db.prepare(`select count(*) n from files where checksum is ${where}`).get()!.n);
    return { hits: hits.slice(0, limit), more: hits.length > limit, withText: count("not null"), without: count("null") };
  });
}

/** Size of the store, for the user. */
export const storeSize = (opts: StoreOptions) => (existsSync(opts.db) ? statSync(opts.db).size : 0);
