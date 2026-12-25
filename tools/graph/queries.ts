// Questions to the graph index. Everything opens it read-only.

import { existsSync } from "node:fs";
import type { DatabaseSync } from "node:sqlite";
import { squash } from "./extract.ts";
import { openDatabase } from "./sqlite.ts";

export type Row = Record<string, string | number | null>;

export function withDb<T>(file: string, fn: (db: DatabaseSync) => T): T {
  if (!existsSync(file)) throw new Error("There is no index yet. Build it first: npm run graph -- build");
  const db = openDatabase(file, { readOnly: true });
  try {
    return fn(db);
  } finally {
    db.close();
  }
}

/** One reading SQL statement, at most `limit` rows. */
export function sql(db: DatabaseSync, query: string, limit = 500): { columns: string[]; rows: Row[]; more: boolean } {
  if (!/^\s*(select|with)\b/i.test(query)) throw new Error("Only SELECT queries are possible here.");
  const statement = db.prepare(query);
  const rows: Row[] = [];
  let more = false;
  for (const row of statement.iterate()) {
    if (rows.length === limit) {
      more = true;
      break;
    }
    rows.push({ ...row } as Row);
  }
  return { columns: rows.length ? Object.keys(rows[0]) : statement.columns().map((c) => c.name), rows, more };
}

/** Ready-made queries: name → what it shows and its SQL. */
export const QUERIES: Record<string, { about: string; sql: string }> = {
  "open-bills": { about: "Unpaid and prepared bills, with their matter", sql: "select * from open_bills" },
  "open-todos": { about: "Next steps, questions and tasks of open matters", sql: "select * from open_todos" },
  "my-turn": { about: "Only what waits for the user, by date", sql: "select entity, matter, kind, text, due, matter_id from open_todos where turn = 'user'" },
  "old-todos": { about: "Unticked boxes in history sections or closed matters", sql: "select * from old_todos" },
  collectors: {
    about: "Debt collectors, and in which matter",
    sql: `select "to" as collector, "from" as matter, status, until, evidence from relations where relation = 'COLLECTED_BY'`,
  },
  "shared-numbers": { about: "Matters that carry the same customer, contract or meter number", sql: `select "from", "to", evidence as number from relations where relation = 'SHARES_NUMBER'` },
};

const typed = (q: string) => q.replace(/^(matter|entity|org|person|doc|note):/, "");

/** Notes with this number, however it is spaced there: "1ABC 0099 887766" is "1ABC0099887766". */
function withNumber(db: DatabaseSync, q: string): Row[] {
  const number = squash(q);
  if (number.replace(/\D/g, "").length < 6) return [];
  const at = new RegExp(`(?<!\\d)${number}(?!\\d)`);
  const rows = db.prepare("select n.id, n.type, n.title, n.entity, n.path, n.description, s.title as name, s.body from search s join nodes n on n.id = s.id").all() as Row[];
  return rows.flatMap(({ name, body, ...row }) => {
    const line = `${name}\n${body}`.split("\n").find((l) => at.test(squash(l)));
    return line ? [{ ...row, snippet: line.trim().slice(0, 240) }] : [];
  });
}

/** Nodes whose name fits: exact id or name first, then names containing it, then full text. `rank` only on names. */
export function search(db: DatabaseSync, query: string, limit = 25): Row[] {
  const q = query.normalize("NFC").trim();
  if (!q) return [];
  const rows = db
    .prepare(
      `select id, type, title, entity, path, description,
         case when id = :q or lower(title) = lower(:q) then 0
              when exists (select 1 from json_each(nodes.data, '$.aliases') a where lower(a.value) = lower(:q)) then 1
              else 2 end as rank
       from nodes where rank < 2 or instr(lower(title), lower(:part))
       order by rank, case type when 'Entity' then 0 when 'Organisation' then 1 when 'Person' then 1 when 'Matter' then 2 when 'Note' then 3 else 4 end, title limit :limit`,
    )
    .all({ q, part: typed(q), limit }) as Row[];
  if (rows.length < limit && q.length >= 3) {
    // Every word must occur; quoted, so that nothing is read as search syntax.
    const words = q.split(/\s+/).filter((w) => w.length >= 3).map((w) => `"${w.replace(/"/g, '""')}"`).join(" ");
    const seen = new Set(rows.map((r) => r.id));
    const add = (hits: Row[]) => {
      for (const h of hits) {
        if (rows.length >= limit || seen.has(h.id)) continue;
        seen.add(h.id);
        rows.push(h);
      }
    };
    add(withNumber(db, q));
    if (words) {
      const hits = db
        .prepare(`select n.id, n.type, n.title, n.entity, n.path, n.description, snippet(search, 2, '', '', '…', 40) as snippet
                  from search join nodes n on n.id = search.id where search match ? order by bm25(search, 0, 5, 1) limit ?`)
        .all(words, limit) as Row[];
      add(hits);
    }
  }
  return rows.map((r) => ({ ...r }));
}

export type Related = { id: string; type: string; title: string; entity: string | null; depth: number; via: string; from: string; status: string; until: string | null; path: string | null; source: string | null };

/**
 * Everything up to `depth` edges away. The user's own entities are shown but not
 * passed through (everything hangs on them, so two steps would reach the whole graph),
 * unless `throughEntities`. Names merely found in texts and single documents are left out by default.
 */
export function related(db: DatabaseSync, start: string, depth = 2, opts: { mentions?: boolean; documents?: boolean; throughEntities?: boolean } = {}) {
  // Only names count as a start; a word somewhere in a text would be a wrong guess.
  const named = search(db, start, 6).filter((r) => r.rank !== undefined);
  const node = named[0];
  if (!node) throw new Error(`Nothing found that is called "${start}".`);
  // With an exact name the others are only longer names containing it.
  const otherMatches = named.slice(1).filter((r) => node.rank === 2 || r.rank === node.rank);
  const next = db.prepare(`
    select e.type, e.origin, e.status, e.until, 1 as forward, e.source, n.id, n.type as node_type, n.title, n.entity, n.path from edges e join nodes n on n.id = e.dst where e.src = :id
    union all
    select e.type, e.origin, e.status, e.until, 0, e.source, n.id, n.type, n.title, n.entity, n.path from edges e join nodes n on n.id = e.src where e.dst = :id`);
  const found = new Map<string, Related>();
  let front: { id: string; type: string; title: string }[] = [{ id: String(node.id), type: String(node.type), title: String(node.title) }];
  for (let d = 1; d <= Math.min(Math.max(depth, 1), 6); d++) {
    const reached: typeof front = [];
    for (const f of front) {
      if (d > 1 && f.type === "Entity" && !opts.throughEntities) continue;
      for (const r of next.all({ id: f.id }) as Row[]) {
        const id = String(r.id);
        if (id === node.id || found.has(id)) continue;
        if (!opts.mentions && r.origin === "text") continue;
        if (!opts.documents && r.node_type === "Document") continue;
        const via = r.forward ? `—${r.type}→` : `←${r.type}—`;
        found.set(id, { id, type: String(r.node_type), title: String(r.title), entity: r.entity as string | null, depth: d, via, from: f.title, status: String(r.status), until: r.until as string | null, path: r.path as string | null, source: r.source as string | null });
        reached.push({ id, type: String(r.node_type), title: String(r.title) });
      }
    }
    front = reached;
  }
  return { start: node, otherMatches, related: [...found.values()] };
}

/** What the index can't place or connect, grouped; for one entity or all. */
export function gaps(db: DatabaseSync, entity?: string) {
  const known = db.prepare("select title from nodes where type = 'Entity'").all().map((r) => String(r.title));
  const only = entity && known.find((k) => k.toLowerCase() === entity.toLowerCase());
  if (entity && !only) throw new Error(`No entity "${entity}". There are: ${known.join(", ")}.`);
  const own = (path: unknown) => !only || `${path}/`.startsWith(`Entities/${only}/`);
  const problems = db.prepare("select kind, path, detail from problems order by kind, path").all() as Row[];
  const documents = db.prepare("select noted, count(*) as n from documents where ? is null or entity = ? group by noted").all(only ?? null, only ?? null) as Row[];
  const folders = db
    .prepare(`select folder, count(*) as files, sum(noted = 'no') as unnoted, min(case when noted = 'no' then name end) as example
              from documents group by folder having unnoted > 0 order by unnoted desc, folder`)
    .all() as Row[];
  return {
    documents: Object.fromEntries(["by name", "by folder", "no"].map((k) => [k, Number(documents.find((d) => d.noted === k)?.n ?? 0)])),
    folders: folders.filter((f) => own(f.folder)).map((f) => ({ ...f })),
    problems: problems.filter((p) => own(p.path)).map((p) => ({ ...p })),
  };
}

/** Documents in an entity's folders, and whether a note, log or index names them (that only their folder is named doesn't count). */
export function entityDocuments(db: DatabaseSync): { path: string; entity: string; recorded: boolean }[] {
  return db
    .prepare("select substr(id, 5) as path, entity, noted = 'by name' as recorded from documents where entity is not null order by id")
    .all()
    .map((r) => ({ path: String(r.path), entity: String(r.entity), recorded: r.recorded === 1 }));
}

/** For the picture of the whole: node types and how they connect. */
export function overview(db: DatabaseSync) {
  return {
    builtAt: db.prepare("select value from meta where key = 'builtAt'").get()?.value ?? null,
    nodes: db.prepare("select type, count(*) as n from nodes group by type order by n desc").all().map((r) => ({ ...r })),
    edges: db.prepare(`select a.type as src, case when e.origin in ('proposal', 'front matter') then 'RELATION' else e.type end as type, b.type as dst, e.origin, count(*) as n
                       from edges e join nodes a on a.id = e.src join nodes b on b.id = e.dst group by 1, 2, 3 order by n desc`).all().map((r) => ({ ...r })),
  };
}

export function graph(db: DatabaseSync) {
  return {
    nodes: db.prepare(`select n.id, n.type, n.title, n.entity, m.matter_status as status, m.payment, d.date, d.folder, d.noted from nodes n
                       left join matters m on m.id = n.id left join documents d on d.id = n.id`).all().map((r) => ({ ...r })),
    edges: db.prepare("select src, type, dst, origin, status from edges").all().map((r) => ({ ...r })),
  };
}

export function details(db: DatabaseSync, id: string) {
  const node = db.prepare("select * from nodes where id = ?").get(id);
  if (!node) throw new Error(`No node ${id}.`);
  return {
    ...node,
    data: JSON.parse(String(node.data)),
    text: db.prepare("select body from search where id = ?").get(id)?.body ?? null,
    todos: db.prepare("select kind, text, turn, due, done, old from todos where matter_id = ? order by done, old").all(id).map((r) => ({ ...r })),
    bills: db.prepare("select payee, amount, payment, due, reference, source from bills where matter_id = ?").all(id).map((r) => ({ ...r })),
    edges: db.prepare(`select e.type, e.origin, e.status, e.source, e.evidence, e.src, e.dst, n.id, n.type as node_type, n.title from edges e
                       join nodes n on n.id = case when e.src = :id then e.dst else e.src end where e.src = :id or e.dst = :id
                       order by e.origin = 'text', n.type = 'Document', n.title`).all({ id }).map((r) => ({ ...r })),
  };
}
