// SQLite comes with Node (22.13 and newer). It is loaded only when the graph is
// used: an import at the top would stop the whole tool server on an older Node.

import type { DatabaseSync } from "node:sqlite";

export function openDatabase(file: string, options: { readOnly?: boolean } = {}): DatabaseSync {
  const sqlite = process.getBuiltinModule?.("node:sqlite");
  if (!sqlite) throw new Error(`The graph needs Node.js 22.13 or newer (this is ${process.version}).`);
  return new sqlite.DatabaseSync(file, options);
}
