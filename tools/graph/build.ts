// Builds the graph index (SQLite) from the assistant folder. The files stay the
// only source: the index is thrown away and rebuilt, never edited. Of documents
// only name, date and size are taken; opening them would make Drive download each.

import { randomUUID } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync } from "node:fs";
import { dirname, join, posix } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { GENERATED_MARKER, parseNote, validateMatter } from "../server/src/matters.ts";
import { checkboxes, companyNames, documentName, lineWith, nameTest, nfc, pathReferences, sharedNumbers } from "./extract.ts";
import { linkedPath, noteRelations, partyPath, spellings, type NoteRelation } from "../server/src/relations.ts";
import { readProposals, type Proposals } from "./relations.ts";
import { openDatabase } from "./sqlite.ts";

/** A payment from the assistant's payment record (payments.ts), as far as it is needed here. */
export type LedgerEntry = { id: string; payee: string; amount: number; reference: string; dueDate?: string; matter?: string; status: string };
export type BuildOptions = { root: string; db: string; relationsFile?: string; ledger?: LedgerEntry[] };

const SCHEMA = `
create table meta (key text primary key, value text);
create table nodes (id text primary key, type text not null, title text not null, entity text, path text, description text, data text not null default '{}');
create table edges (src text not null references nodes(id), type text not null, dst text not null references nodes(id),
  origin text not null, status text not null, source text, evidence text,
  until text, -- when the relation ended
  ref text, -- [note, type, to] as written there
  primary key (src, type, dst));
create index edges_dst on edges(dst);
create table matters (id text primary key references nodes(id), entity text, title text, description text, path text, matter_status text,
  next_action text, turn text, due text, deadline text, amount real, payment text, question text, checked text);
create table todos (id text primary key, matter_id text references nodes(id), kind text, text text, turn text, due text, done integer, old integer);
create table bills (id text primary key, matter_id text references nodes(id), payee text, amount real, payment text, due text, reference text, source text);
create table documents (id text primary key references nodes(id), name text, ext text, date text, size integer, folder text, matter_id text, entity text,
  noted text not null, noted_in text);
create table problems (kind text, path text, detail text);
create virtual table search using fts5 (id unindexed, title, body, tokenize = 'trigram remove_diacritics 1');

create view open_bills as
  select m.entity, m.title as matter, b.payee, b.amount, b.payment, b.due, m.next_action, m.question, b.source, b.matter_id
  from bills b left join matters m on m.id = b.matter_id
  where b.payment in ('unpaid', 'prepared') order by b.due is null, b.due;
create view open_todos as
  select m.entity, m.title as matter, t.kind, t.text, t.turn, t.due, m.matter_status, t.matter_id
  from todos t join matters m on m.id = t.matter_id
  where not t.done and not t.old and m.matter_status in ('open', 'waiting')
  order by t.due is null, t.due, m.entity, m.title;
create view old_todos as
  select m.entity, m.title as matter, m.matter_status, t.text, case when t.old then 'in the history section' else 'matter is ' || m.matter_status end as why, t.matter_id
  from todos t join matters m on m.id = t.matter_id
  where not t.done and (t.old or m.matter_status not in ('open', 'waiting'));
create view relations as
  select a.title as "from", a.type as from_type, e.type as relation, b.title as "to", b.type as to_type, e.origin, e.status, e.source, e.evidence, e.until, e.src, e.dst, e.ref
  from edges e join nodes a on a.id = e.src join nodes b on b.id = e.dst;
create view unnoted_documents as
  select entity, folder, name, date, id from documents where noted = 'no' order by folder, name;
`;

/** The assistant's own working files: no knowledge about the user's matters. */
const SYSTEM = new Set(["index.md", "session-layout.md", "inbox-state.md", "inbox-skipped.md", "brief-state.md"]);
/** Copies made before the notes were converted; their content is in today's notes. */
const isBackup = (path: string) => /^Archive\/notes-before-migration/.test(path);

type File = { path: string; name: string; size: number };

function walk(root: string): { files: File[]; folders: Set<string> } {
  const files: File[] = [];
  const folders = new Set<string>();
  const visit = (rel: string) => {
    for (const e of readdirSync(join(root, rel), { withFileTypes: true })) {
      if (e.name.startsWith(".") || e.name === "Icon\r" || e.name.endsWith(".tmp")) continue;
      const path = rel ? `${rel}/${e.name}` : e.name;
      if (isBackup(path)) continue;
      if (e.isDirectory()) {
        folders.add(nfc(path));
        visit(path);
      } else if (e.isFile()) files.push({ path: nfc(path), name: nfc(e.name), size: statSync(join(root, path)).size });
    }
  };
  visit("");
  return { files, folders };
}

const str = (v: unknown) => (v === undefined || v === null || v === "" ? null : typeof v === "string" ? v : typeof v === "number" ? String(v) : JSON.stringify(v));
const safeDecode = (s: string) => {
  try {
    return nfc(decodeURIComponent(s));
  } catch {
    return nfc(s);
  }
};
const folderOf = (path: string) => (path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "");

export type BuildResult = { db: string; ms: number; nodes: number; edges: number };

export function build(opts: BuildOptions): BuildResult {
  const started = performance.now();
  if (!existsSync(join(opts.root, "Entities"))) throw new Error(`No "Entities" folder in ${opts.root}.`);
  const { files, folders } = walk(opts.root);
  const relations = readProposals(opts.relationsFile);

  mkdirSync(dirname(opts.db), { recursive: true, mode: 0o700 });
  // Several sessions may build at the same time: each writes a file of its own.
  const tmp = `${opts.db}.${randomUUID()}.new`;
  const db = openDatabase(tmp);
  try {
    db.exec("pragma journal_mode = off; pragma synchronous = off;" + SCHEMA + "begin");
    fill(db, opts, files, folders, relations);
    db.prepare("insert into meta values (?, ?)").run("builtAt", new Date().toISOString());
    db.exec("commit");
    const count = (t: string) => Number(db.prepare(`select count(*) n from ${t}`).get()!.n);
    const result = { db: opts.db, nodes: count("nodes"), edges: count("edges") };
    db.close();
    chmodSync(tmp, 0o600);
    renameSync(tmp, opts.db); // readers see the old index or the new one, never half of one
    return { ...result, ms: Math.round(performance.now() - started) };
  } catch (e) {
    if (db.isOpen) db.close();
    rmSync(tmp, { force: true });
    throw e;
  }
}

function fill(db: DatabaseSync, opts: BuildOptions, files: File[], folders: Set<string>, proposals: Proposals) {
  const addNode = db.prepare("insert into nodes values (?, ?, ?, ?, ?, ?, ?)");
  const addEdge = db.prepare("insert into edges values (?, ?, ?, ?, ?, ?, ?, ?, ?) on conflict do nothing");
  const addSearch = db.prepare("insert into search values (?, ?, ?)");
  const addProblem = db.prepare("insert into problems values (?, ?, ?)");
  const known = new Set<string>();
  const node = (id: string, type: string, title: string, o: { entity?: string; path?: string; description?: string | null; data?: unknown } = {}) => {
    if (known.has(id)) return;
    known.add(id);
    addNode.run(id, type, title, o.entity ?? null, o.path ?? null, o.description ?? null, JSON.stringify(o.data ?? {}));
  };
  /** origin: folder, front matter, proposal, link, number, filename, text; status: fact, stated, proposed, confirmed, found */
  const edge = (src: string, type: string, dst: string, origin: string, status = "fact", source?: string, evidence?: string, o: { until?: string; ref?: string[] } = {}) => {
    if (src !== dst) addEdge.run(src, type, dst, origin, status, source ?? null, evidence ?? null, o.until ?? null, o.ref ? JSON.stringify(o.ref) : null);
  };

  const texts = new Map<string, string>(files.filter((f) => f.name.endsWith(".md")).map((f) => [f.path, nfc(readFileSync(join(opts.root, f.path), "utf8"))]));

  // ---- entities and matters
  const entities = [...folders].filter((p) => /^Entities\/[^/]+$/.test(p)).map((p) => p.slice(9)).sort();
  /** Every spelling that leads to a node, lower case. */
  const byName = new Map<string, string>();
  const names = new Map<string, string[]>();
  const name = (id: string, ...all: (string | undefined)[]) => {
    for (const n of all) {
      if (!n) continue;
      if (!byName.has(nfc(n).toLowerCase())) byName.set(nfc(n).toLowerCase(), id);
      names.set(id, [...(names.get(id) ?? []), nfc(n)]);
    }
  };
  for (const e of entities) {
    const path = `Entities/${e}/profile.md`;
    const profile = parseNote(texts.get(path) ?? "");
    const title = str(profile.data.title) ?? e;
    node(`entity:${e}`, "Entity", e, { entity: e, path: texts.has(path) ? path : `Entities/${e}`, description: str(profile.data.description), data: { legalName: title } });
    addSearch.run(`entity:${e}`, `${e} ${title}`, profile.body);
    const legal = /Legal name: ([^\n(]+)/.exec(profile.body)?.[1].replace(/ i\.L\./, "").trim();
    name(`entity:${e}`, e, ...spellings(title), legal);
  }

  type Matter = { id: string; entity: string; folder: string; name: string };
  const matters: Matter[] = [...folders]
    .map((p) => /^Entities\/([^/]+)\/Matters\/([^/]+)$/.exec(p))
    .filter((m) => m !== null)
    .map((m) => ({ id: `matter:${m[1]}/${m[2]}`, entity: m[1], folder: m[0], name: m[2] }));
  const addMatter = db.prepare("insert into matters values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
  const addTodo = db.prepare("insert into todos values (?, ?, ?, ?, ?, ?, ?, ?)");
  const addBill = db.prepare("insert into bills values (?, ?, ?, ?, ?, ?, ?, ?)");
  const ledger = (opts.ledger ?? []).map((l) => ({ ...l, matterId: l.matter ? matters.find((m) => nfc(l.matter!).includes(m.folder) || nfc(l.matter!) === m.name)?.id : undefined }));

  for (const m of matters) {
    const path = `${m.folder}/notes.md`;
    const note = parseNote(texts.get(path) ?? "");
    const d = note.data;
    const title = str(d.title) ?? m.name;
    const status = str(d.matter_status);
    node(m.id, "Matter", title, { entity: m.entity, path: m.folder, description: str(d.description), data: d });
    edge(`entity:${m.entity}`, "HAS_MATTER", m.id, "folder");
    const amount = typeof d.amount === "number" ? d.amount : null;
    addMatter.run(m.id, m.entity, title, str(d.description), m.folder, status, str(d.next_action), str(d.turn), str(d.due), str(d.deadline), amount, str(d.payment), str(d.question), str(d.checked));
    addSearch.run(m.id, `${title} ${m.name}`, `${str(d.description) ?? ""}\n${note.body}\n${texts.get(`${m.folder}/log.md`) ?? ""}`);

    if (!texts.has(path)) addProblem.run("matter without notes.md", m.folder, "The folder has documents or subfolders but no note.");
    else if (note.error) addProblem.run("invalid note", path, note.error);
    else if (!note.hasFrontMatter) addProblem.run("invalid note", path, "No front matter (not migrated).");
    else for (const p of validateMatter(d)) addProblem.run("invalid note", path, p);

    let n = 0;
    const todo = (kind: string, text: string, done = false, old = false) =>
      addTodo.run(`${m.id}#${++n}`, m.id, kind, text, kind === "task" ? null : kind === "question" ? "user" : str(d.turn), kind === "task" ? null : str(d.due), done ? 1 : 0, old ? 1 : 0);
    if (str(d.next_action)) todo("next step", str(d.next_action)!);
    if (str(d.question)) todo("question", str(d.question)!);
    for (const c of checkboxes(note.body)) todo("task", c.text, c.done, c.old);

    if (d.payment && d.payment !== "none") addBill.run(m.id, m.id, null, amount, str(d.payment), str(d.due), null, "note");
  }
  for (const m of matters) name(m.id, `${m.entity}/${m.name}`);

  // ---- the assistant's payment record: the payee, and bills the notes don't show
  for (const l of ledger.filter((x) => x.status === "open")) {
    const row = l.matterId && db.prepare("select * from bills where id = ?").get(l.matterId);
    if (row && row.payment !== "paid" && (row.amount === null || Math.abs(Number(row.amount) - l.amount) < 0.005)) {
      db.prepare("update bills set payee = ?, amount = ?, reference = ?, due = coalesce(due, ?), source = 'note and payment record' where id = ?").run(l.payee, l.amount, l.reference, l.dueDate ?? null, l.matterId!);
    } else {
      addBill.run(`payment:${l.id}`, l.matterId ?? null, l.payee, l.amount, "prepared", l.dueDate ?? null, l.reference, "payment record");
      addProblem.run("payment differs", l.matter ?? "(no matter)", `Payment ${l.id} (${l.payee}, ${l.amount.toFixed(2)} EUR) is still open in the payment record, but not in the matter's note.`);
    }
  }

  // ---- organisations and people
  const party = (p: { name: string; kind?: string; aliases?: string[] }, o: { path?: string; description?: string | null } = {}) => {
    const kind = p.kind === "Person" ? "Person" : "Organisation";
    const id = byName.get(nfc(p.name).toLowerCase()) ?? `${kind === "Person" ? "person" : "org"}:${nfc(p.name)}`;
    node(id, kind, nfc(p.name), { ...o, data: { aliases: p.aliases ?? [] } });
    name(id, p.name, ...(p.aliases ?? []));
    return id;
  };
  /** The notes that can carry relations, with their subject. */
  const subjects = new Map<string, string>([
    ...entities.map((e): [string, string] => [`Entities/${e}/profile.md`, `entity:${e}`]),
    ...matters.map((m): [string, string] => [`${m.folder}/notes.md`, m.id]),
  ]);
  const partyNotes = new Map<string, string>();
  for (const [path, text] of texts) {
    if (!/^Parties\/[^/]+\.md$/.test(path) || SYSTEM.has(posix.basename(path))) continue;
    const note = parseNote(text);
    if (note.error) addProblem.run("invalid note", path, note.error);
    const title = str(note.data.title) ?? posix.basename(path, ".md");
    const id = party({ name: title, kind: String(note.data.type), aliases: Array.isArray(note.data.aliases) ? note.data.aliases.map(String) : [] }, { path, description: str(note.data.description) });
    name(id, posix.basename(path, ".md"));
    addSearch.run(id, title, note.body);
    partyNotes.set(path, id);
    subjects.set(path, id);
  }
  for (const p of proposals.parties) {
    const id = party(p);
    if (!subjects.has(partyPath(p.name))) subjects.set(partyPath(p.name), id);
  }
  type Stated = NoteRelation & { in: string; origin: string };
  const written: Stated[] = [...subjects.keys()].flatMap((path) => {
    const { relations, problems } = noteRelations(parseNote(texts.get(path) ?? "").data);
    for (const p of problems) addProblem.run("invalid relation", path, p);
    return relations.map((r) => ({ ...r, in: path, origin: "front matter" }));
  });
  const relations: Stated[] = [...written, ...proposals.relations.map((r) => ({ ...r, origin: "proposal" }))];
  // Names without a note of their own exist through the relations that name them.
  for (const r of relations) if (r.status !== "rejected" && !r.to.startsWith("/")) party({ name: r.to, kind: r.kind, aliases: r.aliases });
  const findKnown = nameTest([...names.values()].flat());
  for (const [path, text] of texts) {
    if (SYSTEM.has(posix.basename(path))) continue;
    for (const company of companyNames(text)) {
      if (findKnown(company)) continue;
      node(`org:${company}`, "Organisation", company, { data: { aliases: [], foundInText: true } });
      name(`org:${company}`, company);
    }
  }

  // ---- other notes and documents
  const place = (path: string) => {
    const [top, entity] = path.split("/");
    const own = top === "Entities" && known.has(`entity:${entity}`) ? entity : undefined;
    const matter = matters.find((m) => path.startsWith(`${m.folder}/`));
    return { entity: own, matter, parent: matter?.id ?? (own ? `entity:${own}` : undefined) };
  };
  /** The node a text file speaks for: its matter, its entity, or itself. */
  const speaker = new Map<string, string>();
  const allText = [...texts].filter(([p]) => !SYSTEM.has(posix.basename(p)));
  for (const [path, text] of texts) {
    const base = posix.basename(path);
    if (SYSTEM.has(base)) continue;
    const { entity, matter, parent } = place(path);
    if (partyNotes.has(path)) speaker.set(path, partyNotes.get(path)!);
    else if (matter && (path === `${matter.folder}/notes.md` || path === `${matter.folder}/log.md`)) speaker.set(path, matter.id);
    else if (path === `Entities/${entity}/profile.md`) speaker.set(path, `entity:${entity}`);
    else {
      const id = `note:${path}`;
      const note = parseNote(text);
      const title = str(note.data.title) ?? /^# (.+)$/m.exec(note.body)?.[1] ?? base.replace(/\.md$/, "");
      node(id, "Note", title, { entity, path, description: str(note.data.description) });
      if (parent) edge(parent, "HAS_NOTE", id, "folder");
      addSearch.run(id, `${title} ${base}`, note.body);
      speaker.set(path, id);
    }
  }

  const documents = files.filter((f) => !f.name.endsWith(".md"));
  const paths = new Set([...files.map((f) => f.path), ...folders]);
  const resolvePath = (target: string, from: string): string | undefined => {
    const entity = place(from).entity;
    const t = target.replace(/\/+$/, "");
    const tries = [posix.join(folderOf(from), t), t, ...(entity ? [`Entities/${entity}/${t}`, `Entities/${entity}/Matters/${t}`] : [])];
    return tries.map((p) => posix.normalize(p)).find((p) => paths.has(p));
  };
  /** Which note speaks of which file or folder. */
  const pointed = new Map<string, string>();
  const nodeOf = (path: string): string | undefined => {
    if (speaker.has(path)) return speaker.get(path);
    const matter = matters.find((m) => m.folder === path);
    if (matter) return matter.id;
    const entity = /^Entities\/([^/]+)$/.exec(path)?.[1];
    if (entity) return `entity:${entity}`;
    return known.has(`doc:${path}`) ? `doc:${path}` : undefined;
  };

  const addDocument = db.prepare("insert into documents values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
  const senders = [...names].filter(([id]) => /^(org|person):/.test(id)).map(([id, n]) => ({ id, starts: nameTest(n) }));
  const references = allText.flatMap(([from, text]) => pathReferences(text).map((r) => ({ from, ...r, path: resolvePath(r.target, from) })));
  // An index.md kept by hand (a company's Expenses) records documents too, but is no note of its own.
  const indexes = [...texts].filter(([p, t]) => posix.basename(p) === "index.md" && !t.includes(GENERATED_MARKER));
  const inIndexes = indexes.flatMap(([from, text]) => pathReferences(text).map((r) => ({ from, path: resolvePath(r.target, from) })));
  for (const r of [...references, ...inIndexes]) if (r.path && !pointed.has(r.path)) pointed.set(r.path, r.from);
  // Folders so general that naming them says nothing about the files in them.
  const covers = (folder: string) => !/^(Entities|Archive|Matters)?$|^Entities\/[^/]+(\/Matters(\/[^/]+)?)?$/.test(folder);

  const stemOf = (name: string) => name.replace(/\.[^.]+$/, "");
  const sameName = new Map<string, number>();
  for (const f of documents) sameName.set(f.name, (sameName.get(f.name) ?? 0) + 1);
  const recording = [...allText, ...indexes];
  /** The note that names a document. "Rechnung.pdf" is not named by "2029-11-02 Stadtstrom Rechnung.pdf". */
  const namedIn = (f: File): string | undefined => {
    const stem = stemOf(f.name);
    // A short or general name ("Scan", "Rechnung") only counts with its extension.
    const names = [f.name, ...(stem.length >= 12 ? [stem] : [])];
    const hits = recording.filter(([p, t]) => names.some((n) => t.includes(n)) && (sameName.get(f.name) === 1 || f.path.startsWith(`${folderOf(p)}/`)));
    if (!hits.length) return undefined;
    const longer = documents.filter((d) => stemOf(d.name) !== stem).flatMap((d) => [d.name, stemOf(d.name)]).filter((n) => names.some((own) => n.length > own.length && n.includes(own)));
    return hits.find(([, t]) => {
      const rest = longer.reduce((s, n) => s.replaceAll(n, "\0"), t);
      return names.some((n) => rest.includes(n));
    })?.[0];
  };

  for (const f of documents) {
    const { entity, matter, parent } = place(f.path);
    const { date, title, ext } = documentName(f.name);
    const id = `doc:${f.path}`;
    const folder = folderOf(f.path);
    let notedIn = pointed.get(f.path) ?? namedIn(f);
    let noted = notedIn ? "by name" : "no";
    for (let up = folder; noted === "no" && covers(up); up = folderOf(up)) {
      if (pointed.has(up)) [noted, notedIn] = ["by folder", pointed.get(up)];
    }
    node(id, "Document", title, { entity, path: f.path, data: { date, ext, size: f.size, noted } });
    addDocument.run(id, f.name, ext, date ?? null, f.size, folder, matter?.id ?? null, entity ?? null, noted, notedIn ?? null);
    addSearch.run(id, f.name, folder);
    if (parent) edge(parent, "HAS_DOCUMENT", id, "folder");
    for (const s of senders) {
      const hit = s.starts(title.slice(0, 60));
      if (hit && title.startsWith(hit)) edge(id, "FROM", s.id, "filename", "found", f.path);
    }
  }

  // ---- relations: written down, linked, sharing a number, named in the text
  const answered = new Set<string>();
  for (const r of relations) {
    const from = subjects.get(r.in);
    const target = linkedPath(r.to);
    const to = target ? subjects.get(target) : byName.get(r.to.toLowerCase());
    const key = `${from}|${r.type}|${to ?? r.to}`;
    if (r.origin === "front matter") answered.add(key);
    else if (answered.has(key)) continue; // the note has it by now, or the user said no
    if (r.status === "rejected") continue;
    if (from && to) edge(from, r.type, to, r.origin, r.status, r.source ? (linkedPath(r.source) ?? `${folderOf(r.in)}/${safeDecode(r.source)}`) : r.in, r.quote, { until: r.until, ref: [r.in, r.type, r.to] });
    else addProblem.run("relation to a missing note", r.in, `${r.type} → ${from ? target : r.in}: there is no such note.`);
  }
  for (const r of references) {
    const source = speaker.get(r.from);
    const target = r.path && nodeOf(r.path);
    if (source && target) {
      const own = target.startsWith("doc:") && place(r.path!).parent === source;
      if (!own) edge(source, "REFERS_TO", target, "link", "fact", r.from, r.target);
    } else if (r.link && posix.join(folderOf(r.from), r.target).startsWith("../")) {
      continue; // a document in the user's own folders, outside the assistant's: not looked at
    } else if (!r.path && (r.link || r.target.startsWith("Entities/"))) addProblem.run("broken reference", r.from, r.target);
  }
  const matterText = new Map(matters.map((m) => [m.id, `${texts.get(`${m.folder}/notes.md`) ?? ""}\n${texts.get(`${m.folder}/log.md`) ?? ""}`]));
  for (const s of sharedNumbers(matterText)) {
    s.ids.forEach((a, i) => s.ids.slice(i + 1).forEach((b) => edge(a, "SHARES_NUMBER", b, "number", "found", undefined, s.number)));
  }
  const parties = [...names].filter(([id]) => /^(org|person|entity):/.test(id)).map(([id, n]) => ({ id, find: nameTest(n) }));
  for (const [path, text] of allText) {
    const source = speaker.get(path)!;
    for (const p of parties) {
      const hit = p.find(text);
      if (hit && !(p.id.startsWith("entity:") && place(path).entity === p.id.slice(7))) edge(source, "MENTIONS", p.id, "text", "found", path, lineWith(text, hit));
    }
    // Other matters by their full or, within the same entity, short path without backticks.
    for (const m of matters) {
      if (m.id === source) continue;
      const own = place(path).entity === m.entity;
      const at = nameTest([m.folder, ...(own ? [`Matters/${m.name}`] : [])])(text);
      if (at) edge(source, "REFERS_TO", m.id, "link", "fact", path, lineWith(text, at));
    }
  }

  // ---- problems that need the whole graph
  for (const f of documents) {
    if (!place(f.path).entity && !f.path.startsWith("Archive/")) addProblem.run("file outside the entities", f.path, "Not in any entity or matter folder.");
  }
  const lonely = db.prepare(`
    select n.id, n.path, n.type from nodes n where n.type in ('Matter', 'Note')
      and not exists (select 1 from edges e where (e.src = n.id or e.dst = n.id) and e.origin <> 'folder')`).all();
  for (const l of db.prepare("select src, type, dst, ref, evidence from edges where status = 'proposed' and origin = 'front matter'").all()) {
    const [path, type, to] = JSON.parse(String(l.ref));
    addProblem.run("relation to confirm", path, `${type} → ${linkedPath(to) ?? to}${l.evidence ? ` ("${l.evidence}")` : ""}`);
  }
  for (const l of lonely) {
    const about = l.type === "Matter" ? "The matter has no relation to an organisation, a person or another matter." : "No relation, and no other note refers to it.";
    addProblem.run("note without relations", String(l.path), about);
  }
}
