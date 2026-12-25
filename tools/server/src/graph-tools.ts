// The graph tools: what is connected to what, where something occurs, and what is
// not connected or described. The index behind them is in tools/graph (see its README);
// it is rebuilt from the notes on every call (about half a second), so it is never out of date.
// The text of documents is kept separately (text-store.ts), because getting it is slow.

import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { build } from "../../graph/build.ts";
import { liveOptions } from "../../graph/live.ts";
import { gaps, related, search, withDb, type Row } from "../../graph/queries.ts";
import { textSource } from "./drive.ts";
import { googleReadsDocuments } from "./places.ts";
import { liveStore, searchTexts, sync, update } from "./text-store.ts";

/** Runs a tool body and turns its result or error into an MCP result (from index.ts). */
type Run = (fn: () => Promise<unknown>) => Promise<any>;

const NO_TEXT = "The text inside documents can't be searched where the notes are kept now: it comes from Google, for the main account's Drive only. Notes and file names are searched.";
const MAX_CONNECTIONS = 150;
const MAX_FOLDERS = 25;

function fresh<T>(fn: Parameters<typeof withDb<T>>[1]): T {
  const options = liveOptions();
  build(options);
  return withDb(options.db, fn);
}

/** Only the fields that say something. */
const compact = (row: Row, keys: string[]) => Object.fromEntries(keys.filter((k) => row[k] !== null && row[k] !== undefined && row[k] !== "").map((k) => [k, row[k]]));

export function graphRelated(a: { name: string; depth?: number; includeMentions?: boolean; includeDocuments?: boolean }) {
  return fresh((db) => {
    const r = related(db, a.name, a.depth ?? 2, { mentions: a.includeMentions, documents: a.includeDocuments });
    const shown = r.related.slice(0, MAX_CONNECTIONS);
    return {
      start: compact(r.start, ["title", "type", "entity", "path", "description"]),
      ...(r.otherMatches.length ? { otherMatches: r.otherMatches.map((m) => compact(m, ["title", "type", "entity"])) } : {}),
      connections: shown.map((c) => {
        const what = c.type === "Matter" && c.entity ? `${c.type}, ${c.entity}` : c.type;
        const sure = ["fact", "confirmed", "stated"].includes(c.status) ? "" : ` [${c.status}${c.source ? `, see ${c.source}` : ""}]`;
        return `${c.depth}: ${c.from} ${c.via} ${c.title} (${what})${c.until ? ` until ${c.until}` : ""}${sure}`;
      }),
      ...(r.related.length > MAX_CONNECTIONS ? { notShown: r.related.length - MAX_CONNECTIONS } : {}),
      // Where to read on.
      paths: shown.filter((c) => c.path && c.type !== "Document").map((c) => c.path),
    };
  });
}

const inAssistant = (path: string, roots: string[]) => path.replace(`${roots[0].replace(/\/Entities$/, "")}/`, "");

/** Documents whose text has it. Their paths are brought up to date first; nothing is downloaded. */
async function inDocuments(a: { text: string; entity?: string; limit?: number }) {
  const store = liveStore();
  if (!store) return googleReadsDocuments() ? {} : { notSearched: NO_TEXT };
  await sync(store);
  const r = searchTexts(store, a.text, { limit: a.limit, under: a.entity && `${store.roots[0]}/${a.entity}` });
  return {
    documents: r.hits.map((h) => ({ ...h, path: inAssistant(h.path, store.roots) })),
    ...(r.more ? { moreDocuments: true } : {}),
    ...(r.without ? { notSearched: `${r.without} of ${r.withText + r.without} documents have no stored text yet (index_update gets it).` } : {}),
  };
}

export async function graphSearch(a: { text: string; entity?: string; limit?: number }) {
  return { ...searchNotes(a), ...(await inDocuments(a)) };
}

/** One run of getting missing document text. Ends before a client gives up waiting. */
export async function indexUpdate(a: { limit?: number } = {}) {
  const store = liveStore();
  if (!store) {
    if (!googleReadsDocuments()) throw new Error(NO_TEXT);
    liveOptions(); // throws and says why there is no folder
  }
  const { stopped, failed, ...r } = await update(store!, textSource, { limit: a.limit ?? 100, maxMs: 45_000 });
  return {
    ...r,
    ...(failed.length ? { failed: failed.slice(0, 10).map((f) => ({ ...f, path: inAssistant(f.path, store!.roots) })), failedCount: failed.length } : {}),
    ...(stopped === "time" ? { note: "Stopped after 45 seconds; call again to go on." } : stopped ? { stopped } : {}),
  };
}

function searchNotes(a: { text: string; entity?: string; limit?: number }) {
  return fresh((db) => {
    const limit = a.limit ?? 20;
    // One entity's hits are picked afterwards, so look further than the limit.
    const hits = search(db, a.text, a.entity ? 500 : limit).filter((h) => !a.entity || String(h.entity ?? "").toLowerCase() === a.entity.toLowerCase());
    return { hits: hits.slice(0, limit).map((h) => compact(h, ["title", "type", "entity", "path", "snippet"])) };
  });
}

export function graphGaps(a: { entity?: string } = {}) {
  return fresh((db) => {
    const g = gaps(db, a.entity);
    const findings: Record<string, string[]> = {};
    for (const p of g.problems) (findings[String(p.kind)] ??= []).push(p.kind === "note without relations" ? String(p.path) : `${p.path}: ${p.detail}`);
    return {
      documents: { namedInANote: g.documents["by name"], onlyTheirFolderIsNamed: g.documents["by folder"], inNoNote: g.documents.no },
      foldersWithDocumentsInNoNote: g.folders.slice(0, MAX_FOLDERS).map((f) => `${f.folder || "(top folder)"}: ${f.unnoted} of ${f.files}`),
      ...(g.folders.length > MAX_FOLDERS ? { moreFolders: g.folders.length - MAX_FOLDERS } : {}),
      findings,
    };
  });
}

export function registerGraphTools(server: McpServer, run: Run) {
  const annotations = { readOnlyHint: true, openWorldHint: false };
  server.registerTool(
    "graph_related",
    {
      title: "What is connected",
      description:
        "What is connected to an entity, matter, organisation or person, up to `depth` steps away: shareholders, advisors, collectors, matters that share a customer or meter number, notes that refer to each other. " +
        "Each line is `step: from —RELATION→ to`. Lines marked [proposed] are not confirmed by the user and [found] were matched automatically: check the note before stating them as fact. " +
        "The user's own entities are shown but not passed through. Changes nothing.",
      inputSchema: {
        name: z.string().min(1).describe('Name or other spelling, e.g. "Stadtwerke", or a matter as "Anna Muster/Strom".'),
        depth: z.number().int().min(1).max(4).optional().describe("How many steps away. Default 2."),
        includeMentions: z.boolean().optional().describe("Also names that merely occur in a note's text (many, less certain)."),
        includeDocuments: z.boolean().optional().describe("Also single documents (can be hundreds)."),
      },
      annotations,
    },
    async (a) => run(async () => graphRelated(a)),
  );
  server.registerTool(
    "graph_search",
    {
      title: "Search notes and documents",
      description:
        "Find where a name, word or number occurs: `hits` are notes, logs, profiles and file names, `documents` are filed documents whose text has it (letters, contracts, scans). " +
        "Numbers are found however they are spaced (customer, contract, meter number, IBAN). Scans are read by text recognition, so a misread word is not found: try another word or number before saying something doesn't exist. " +
        "`notSearched` says how many documents have no stored text yet. Scans still in the inbox: scans_list with textContains.",
      inputSchema: {
        text: z.string().min(2).describe("Name, number or words; all words must occur."),
        entity: z.string().optional().describe("Only this entity (folder name)."),
        limit: z.number().int().min(1).max(100).optional().describe("Default 20."),
      },
      annotations,
    },
    async (a) => run(() => graphSearch(a)),
  );
  server.registerTool(
    "graph_gaps",
    {
      title: "What is not connected or described",
      description:
        "Where the notes have gaps: matters and notes without any relation, matter folders without a note, references that lead nowhere, relations the user has not confirmed yet, files outside the entities, bills whose note and payment record differ, and folders with documents that no note speaks of. " +
        "For tidying up when the user asks for it; what is open or due is in matters_overview. Changes nothing.",
      inputSchema: { entity: z.string().optional().describe("Only this entity (folder name). Default: all.") },
      annotations,
    },
    async (a) => run(async () => graphGaps(a)),
  );
  server.registerTool(
    "index_update",
    {
      title: "Update the document text store",
      description:
        "Get the text of filed documents that are new or changed, so that graph_search finds words inside them. Reads from Drive and stores the text on this Mac only (~/.admin-assistant/text). " +
        "One call does up to `limit` documents or 45 seconds; `left` says how many are still without text. If `stopped` names Google's limit, go on the next day.",
      inputSchema: { limit: z.number().int().min(1).max(500).optional().describe("Default 100.") },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    async (a) => run(() => indexUpdate(a)),
  );
}
