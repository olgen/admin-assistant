// Where the user's own graph is: notes in the synced folder, index and relations in ~/.admin-assistant/graph.

import { join } from "node:path";
import { localDrive, localDriveProblem } from "../server/src/local.ts";
import { readLedger } from "../server/src/payments.ts";
import { STATE_DIR } from "../server/src/store.ts";
import type { BuildOptions } from "./build.ts";

export function liveOptions(): BuildOptions {
  const drive = localDrive();
  if (!drive) {
    throw new Error(localDriveProblem() ?? 'The graph needs the "Admin Assistant" folder on this Mac, synced by its cloud app (e.g. Google Drive for desktop). It was not found.');
  }
  const dir = join(STATE_DIR, "graph");
  return { root: drive.assistant, db: join(dir, "graph.db"), relationsFile: join(dir, "relations.yaml"), ledger: readLedger() };
}
