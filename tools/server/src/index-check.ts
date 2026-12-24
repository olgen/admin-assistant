// Rule: a document is indexed when it is added to the assistant folder
// (docs/design-indexing.md, section 4). This checks it, and catches up in the background:
// the hook index-documents.mjs starts `index-documents` when a session starts, answers or ends.

import { closeSync, existsSync, openSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { textSource } from "./drive.ts";
import { liveStore, missing, sync, update, type Missing, type StoreOptions, type UpdateResult } from "./text-store.ts";

export type Check = { documents: number; indexed: number; missing: Missing[]; /** Files of kinds the store doesn't read, by extension. */ otherKinds: Record<string, number> };

/** Is every document in the assistant folder indexed? Opens and downloads nothing. */
export async function checkIndex(store: StoreOptions): Promise<Check> {
  const s = await sync(store);
  const open = missing(store);
  return { documents: s.files, indexed: s.files - open.length, missing: open, otherKinds: s.otherKinds };
}

/** One line for the overview, only if something is missing. */
export async function indexNote(): Promise<string | undefined> {
  const store = liveStore();
  if (!store || !existsSync(store.db)) return undefined;
  const c = await checkIndex(store);
  if (!c.missing.length) return undefined;
  const failed = c.missing.filter((m) => m.state === "failed").length;
  return `${c.missing.length} of ${c.documents} documents are not searchable yet${failed ? ` (${failed} failed; index_update tries again and says why)` : ""}.`;
}

const PER_RUN = 25;

/** Runs `fn` unless another process is already at it. */
export async function alone<T>(lock: string, fn: () => Promise<T>): Promise<T | undefined> {
  if (existsSync(lock)) {
    const pid = Number(readFileSync(lock, "utf8"));
    try {
      if (pid) process.kill(pid, 0);
      return undefined;
    } catch {
      unlinkSync(lock); // left behind by a process that is gone
    }
  }
  let file: number;
  try {
    file = openSync(lock, "wx", 0o600);
  } catch {
    return undefined; // another one was faster
  }
  writeFileSync(file, String(process.pid));
  closeSync(file);
  try {
    return await fn();
  } finally {
    unlinkSync(lock);
  }
}

/** What the hook starts: index what was added, a few documents at a time, and note the result. */
export async function indexInBackground(): Promise<void> {
  const store = liveStore();
  if (!store || !existsSync(store.db)) return; // not in use here
  const dir = dirname(store.db);
  await alone(join(dir, "update.lock"), async () => {
    let result: UpdateResult | { error: string };
    try {
      result = await update(store, textSource, { limit: PER_RUN, maxMs: 120_000 });
    } catch (e) {
      result = { error: (e as Error).message };
    }
    writeFileSync(join(dir, "last-run.json"), JSON.stringify({ at: new Date().toISOString(), ...result }, null, 2), { mode: 0o600 });
  });
}
