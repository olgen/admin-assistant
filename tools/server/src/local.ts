// The assistant's folder on this computer. By default it is in the signed-in Google
// account's Drive, synced by Google Drive for desktop: notes and filing work on it
// directly (no Drive request quota, no size limit) and the Drive app syncs the
// result. If it isn't there, callers fall back to the Drive connector.
// The user can choose another place (iCloud, another account; see places.ts). Then
// there is no fallback: that connection would write somewhere else.
//
// Without a choice only the synced Drive of the signed-in Google account counts
// (~/Library/CloudStorage/GoogleDrive-<address>), so two accounts never mix.
//
// ADMIN_ASSISTANT_LOCAL_DRIVE=<path of "My Drive"> picks a folder (e.g. for tests),
// ADMIN_ASSISTANT_LOCAL_DRIVE=off disables local-first completely.

import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve, sep } from "node:path";
import { ASSISTANT, chosenKnowledge, onlyOnDisk } from "./places.ts";
import { STATE_DIR, sameAccount, signedInEmail } from "./store.ts";

export type LocalDrive = { myDrive: string; assistant: string };
let cached: { key: string; drive: LocalDrive } | undefined;

/** Find the synced folder that holds the assistant folder (the user's choice, else the signed-in account's "My Drive"), or null. */
export function localDrive(): LocalDrive | null {
  const place = chosenKnowledge()?.root;
  const key = JSON.stringify([signedInEmail(), place]);
  // Look again each time: another session may have changed the place, or the cloud app has quit.
  if (cached && cached.key === key && existsSync(cached.drive.assistant)) return cached.drive;
  cached = undefined;
  try {
    blocked = null;
    const drive = findLocalDrive(signedInEmail(), place);
    if (drive) cached = { key, drive };
    return drive;
  } catch (e) {
    if (!isPermissionError(e)) throw e;
    // Once the user grants access, the next call finds the folder.
    blocked = permissionFix();
    return null;
  }
}

/** Forget the remembered location. */
export function resetLocalDrive() {
  cached = undefined;
}

/** macOS privacy settings (TCC) refuse the app access to ~/Library/CloudStorage. */
export function isPermissionError(e: unknown): boolean {
  const code = (e as NodeJS.ErrnoException)?.code;
  return code === "EPERM" || code === "EACCES";
}

export const PERMISSION_FIX =
  "macOS doesn't let this app read the synced Google Drive folder, so Drive is used over the internet instead (slower, with a daily limit). " +
  "To fix: System Settings → Privacy & Security → Files & Folders → the app you are using (Claude, Claude Code or your terminal app; each is listed separately) → turn on Google Drive (or allow it when macOS asks), then try again.";

const permissionFix = () => {
  const place = onlyOnDisk();
  return place
    ? `macOS doesn't let this app read the folder with the assistant's notes (${place.root}). Nothing was read or written. ` +
        "To fix: System Settings → Privacy & Security → Files & Folders → the app you are using (Claude, Claude Code or your terminal app; each is listed separately) → turn on that folder (iCloud Drive, Google Drive, …), then try again."
    : PERMISSION_FIX;
};

let blocked: string | null = null;

/** Why the local Drive folder can't be used right now, if macOS blocks it. */
export function localDriveProblem(): string | null {
  return blocked;
}

/** Run `fn` on the local folder; on a macOS permission error, note it and return undefined so callers fall back to Drive. */
export function tryLocal<T>(fn: () => T): T | undefined {
  try {
    return fn();
  } catch (e) {
    if (!isPermissionError(e)) throw e;
    blocked = permissionFix();
    cached = undefined;
    return undefined;
  }
}

function findLocalDrive(email: string | undefined, place: string | undefined): LocalDrive | null {
  const env = process.env.ADMIN_ASSISTANT_LOCAL_DRIVE;
  if (env === "off") return null;
  const candidates: string[] = [];
  if (env) candidates.push(env);
  else if (place) candidates.push(place);
  else {
    const base = join(homedir(), "Library", "CloudStorage");
    if (existsSync(base)) {
      // Without a sign-in there is no account to match, so no local folder.
      const mine = (n: string) => !!email && n.startsWith("GoogleDrive-") && sameAccount(n.slice("GoogleDrive-".length), email);
      for (const acct of readdirSync(base).filter(mine)) {
        // The drive folder is called "My Drive" (or "Meine Ablage" etc. in other languages).
        for (const child of readdirSync(join(base, acct))) candidates.push(join(base, acct, child));
      }
    }
  }
  for (const myDrive of candidates) {
    const assistant = join(myDrive, ASSISTANT);
    if (existsSync(assistant) && statSync(assistant).isDirectory()) {
      readdirSync(assistant); // throws EPERM here if macOS blocks access
      return { myDrive, assistant };
    }
  }
  return null;
}

/** Path below `base` for the given "a/b/c" segments; refuses anything that leaves `base`. */
export function inside(base: string, ...parts: string[]): string {
  const p = resolve(base, ...parts);
  if (p !== resolve(base) && !p.startsWith(resolve(base) + sep)) throw new Error(`Path leaves the folder: ${parts.join("/")}`);
  return p;
}

function isJunk(name: string) {
  return name.startsWith(".") || name.endsWith(".tmp") || name === "Icon\r";
}

export function listDir(dir: string) {
  return readdirSync(dir, { withFileTypes: true })
    .filter((e) => !isJunk(e.name))
    .map((e) => ({ name: e.name, kind: e.isDirectory() ? "folder" : "file", modified: statSync(join(dir, e.name)).mtime.toISOString() }))
    .sort((a, b) => (a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === "folder" ? -1 : 1));
}

export function readText(path: string) {
  return { content: readFileSync(path, "utf8"), modified: statSync(path).mtime.toISOString() };
}

/** Write a text file in place (same file identity, so Drive records a new version). */
export function writeText(path: string, content: string): "created" | "updated" {
  const existed = existsSync(path);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
  return existed ? "updated" : "created";
}

/** Copy a file; never overwrites. */
export function copyNew(from: string, to: string) {
  if (existsSync(to)) throw new Error(`There is already a file at ${to}.`);
  mkdirSync(dirname(to), { recursive: true });
  copyFileSync(from, to);
}

/** Move or rename a file; never overwrites. */
export function moveNew(from: string, to: string) {
  if (existsSync(to)) throw new Error(`There is already a file at ${to}.`);
  mkdirSync(dirname(to), { recursive: true });
  renameSync(from, to);
}

// ---- Where known Drive files are on disk ----
// scans_list remembers where each scan is (path below "My Drive"), so that
// renaming, filing and downloading a scan can use the local copy.

const INDEX_FILE = join(STATE_DIR, "local-index.json");
type Index = Record<string, { rel: string }>;

function readIndex(): Index {
  try {
    return JSON.parse(readFileSync(INDEX_FILE, "utf8"));
  } catch {
    return {};
  }
}

function writeIndex(idx: Index) {
  mkdirSync(STATE_DIR, { recursive: true, mode: 0o700 });
  writeFileSync(INDEX_FILE, JSON.stringify(idx), { mode: 0o600 });
}

export function rememberLocation(entries: { id: string; rel: string }[]) {
  if (!entries.length || onlyOnDisk()) return; // the scans are in another place than the notes
  const idx = readIndex();
  for (const e of entries) idx[e.id] = { rel: e.rel };
  writeIndex(idx);
}

export function forgetOrMove(id: string, rel?: string) {
  const idx = readIndex();
  if (rel) idx[id] = { rel };
  else delete idx[id];
  writeIndex(idx);
}

/** Absolute local path of a known Drive file if it is present on disk. */
export function localPathOf(id: string): { abs: string; rel: string } | null {
  const ld = onlyOnDisk() ? null : localDrive();
  if (!ld) return null;
  const rel = readIndex()[id]?.rel;
  if (!rel) return null;
  const abs = inside(ld.myDrive, rel);
  return existsSync(abs) ? { abs, rel } : null;
}
