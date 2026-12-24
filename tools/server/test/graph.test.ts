import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { build } from "../../graph/build.ts";
import { writeDemo } from "../../graph/demo.ts";
import { checkboxes, companyNames, pathReferences, sharedNumbers } from "../../graph/extract.ts";
import { QUERIES, details, gaps, related, search, sql, withDb } from "../../graph/queries.ts";
import { answerRelation, readProposals } from "../../graph/relations.ts";
import { serve } from "../../graph/server.ts";

const made: string[] = [];
const sample = () => {
  const dir = mkdtempSync(join(tmpdir(), "aa-graph-"));
  made.push(dir);
  const o = writeDemo(dir);
  build(o);
  return o;
};
after(() => made.forEach((d) => rmSync(d, { recursive: true, force: true })));
const run = (file: string, query: string) => withDb(file, (db) => sql(db, query)).rows;

test("open bills come with their matter; note and payment record are one bill", () => {
  const rows = run(sample().db, QUERIES["open-bills"].sql);
  assert.deepEqual(rows.map((r) => [r.matter, r.payee, r.amount, r.source]), [
    ["Stadtstrom", "Stadtstrom GmbH", 84.2, "note and payment record"],
    ["Zahnarzt", "Dentist Beispiel", 40, "payment record"], // the note says paid: reported as a gap too
  ]);
});

test("todos in history sections and ticked ones are not open", () => {
  const o = sample();
  const open = run(o.db, QUERIES["open-todos"].sql).map((r) => r.text);
  assert.ok(open.includes("Compare the meter reading"));
  assert.ok(!open.includes("File the reminder"));
  assert.ok(!open.includes("Ask for the 2027 bill"));
  assert.deepEqual(run(o.db, QUERIES["old-todos"].sql).map((r) => r.text), ["Ask for the 2027 bill"]);
});

test("related: by any spelling, up to the depth, not through the user's entities", () => {
  const { db } = sample();
  const names = (start: string, depth: number, opts = {}) => withDb(db, (d) => related(d, start, depth, opts)).related.map((r) => r.title);
  assert.deepEqual(names("Inkasso Nord", 1), ["Stadtstrom"]);
  assert.ok(names("Inkasso Nord", 3).includes("Anna Muster"));
  assert.ok(!names("Inkasso Nord", 4).includes("Wohnung")); // only through Anna Muster
  assert.ok(names("Inkasso Nord", 4, { throughEntities: true }).includes("Wohnung"));
  assert.ok(names("Zahlenwerk", 1).includes("Tom Beispiel")); // an alias
  assert.throws(() => names("Nobody at all", 1), /Nothing found/);
});

test("gaps: loose notes, unnoted documents, missing notes, broken references, unknown names", () => {
  const g = withDb(sample().db, gaps);
  assert.deepEqual(g.documents, { "by name": 1, "by folder": 2, no: 5 });
  const of = (kind: string) => g.problems.filter((p) => p.kind === kind).map((p) => String(p.path).split("/").at(-1));
  assert.deepEqual(of("note without relations"), ["Bibliothek", "Scans ohne Notiz", "Zahnarzt", "Loose idea.md"]);
  assert.deepEqual(of("matter without notes.md"), ["Scans ohne Notiz"]);
  assert.deepEqual(of("file outside the entities"), ["Stray export.csv"]);
  assert.equal(of("broken reference").length, 1);
  assert.equal(of("payment differs").length, 1);
  assert.equal(of("relation to a missing note").length, 1);
});

test("a reviewed relation survives a rebuild; a rejected one is gone", () => {
  const o = sample();
  const status = (type: string) => run(o.db, `select status from edges where type = '${type}'`).map((r) => r.status);
  const file = readFileSync(o.relationsFile, "utf8");
  const answer = (type: string, a: "confirmed" | "rejected") => answerRelation(o, readProposals(o.relationsFile).relations.find((r) => r.type === type)!, a);
  answer("ADVISED_BY", "confirmed");
  answer("COLLECTED_BY", "rejected");
  build(o);
  assert.deepEqual(status("ADVISED_BY"), ["confirmed"]);
  assert.deepEqual(status("COLLECTED_BY"), []);
  assert.deepEqual(status("LANDLORD").sort(), ["confirmed", "proposed"]); // the first from a note's front matter
  // The answers are in the notes, not in the file.
  assert.equal(readFileSync(o.relationsFile, "utf8"), file);
  assert.match(readFileSync(join(o.root, "Entities/Anna Muster/Matters/Stadtstrom/notes.md"), "utf8"), /^payment: unpaid$[\s\S]*type: COLLECTED_BY\n {4}to: Inkasso Nord\n {4}status: rejected\n {4}by: human:user/m);
  assert.match(readFileSync(join(o.root, "Parties/Zahlenwerk Steuerberatung GmbH.md"), "utf8"), /^---\ntype: Organisation\ntitle: Zahlenwerk Steuerberatung GmbH\naliases:\n {2}- Zahlenwerk\n---\n\n# Zahlenwerk/);
  rmSync(o.relationsFile);
  build(o);
  assert.deepEqual([status("ADVISED_BY"), status("COLLECTED_BY"), status("CONTACT")], [["confirmed"], [], []]);
  assert.ok(withDb(o.db, (d) => related(d, "Zahlenwerk", 1)).related.some((r) => r.title === "Muster Ventures")); // by the alias in its note
});

test("building changes no file of the user, and a failed build keeps the old index", () => {
  const o = sample();
  const state = () => (readdirSync(o.root, { recursive: true }) as string[]).sort().map((f) => [f, statSync(join(o.root, f)).mtimeMs]);
  const before = state();
  build(o);
  assert.deepEqual(state(), before);
  writeFileSync(o.relationsFile, "relations: [unclosed");
  assert.throws(() => build(o), /can't be read/);
  assert.ok(run(o.db, "select count(*) n from nodes")[0].n);
});

test("queries only read", () => {
  const { db } = sample();
  assert.throws(() => run(db, "delete from nodes"), /Only SELECT/);
  assert.throws(() => run(db, "with x as (select 1) delete from nodes"), /readonly/);
  assert.equal(withDb(db, (d) => search(d, 'meter" OR *')).length, 0); // no search syntax from the outside
  assert.ok(withDb(db, (d) => search(d, "meter reading")).some((r) => r.id === "matter:Anna Muster/Stadtstrom"));
  assert.match(String(withDb(db, (d) => details(d, "matter:Anna Muster/Stadtstrom")).text), /Reminder filed/); // log.md included
});

test("the page answers only its own host, and changes only its own page", async () => {
  const o = sample();
  const { server, url } = await serve(o, { port: 0 });
  try {
    const { request } = await import("node:http");
    const status = (path: string, headers: Record<string, string>, method = "GET") =>
      new Promise<number>((done, fail) => request(`${url.replace("localhost", "127.0.0.1")}${path}`, { method, headers }, (r) => (r.resume(), done(r.statusCode!))).on("error", fail).end(method === "POST" ? "{}" : undefined));
    const host = new URL(url).host;
    assert.equal(await status("/api/graph", { host }), 200);
    assert.equal(await status("/api/graph", { host: "evil.example" }), 403);
    assert.equal(await status("/api/build", { host }, "POST"), 403);
    assert.equal(await status("/api/build", { host, "x-graph": "1" }, "POST"), 200);
    assert.equal(await status("/constructor", { host }), 404);
  } finally {
    server.close();
  }
});

test("search finds a number however it is spaced", () => {
  const { db } = sample();
  const ids = (q: string) => withDb(db, (d) => search(d, q)).map((r) => r.id).sort();
  const both = ["matter:Anna Muster/Netzbetreiber", "matter:Anna Muster/Stadtstrom"];
  assert.deepEqual(ids("1ABC0099887766"), both);
  assert.deepEqual(ids("1ABC 0099 887766"), both);
});

test("gaps for one entity", () => {
  const { db } = sample();
  const g = withDb(db, (d) => gaps(d, "muster ventures"));
  assert.deepEqual(g.documents, { "by name": 0, "by folder": 2, no: 1 });
  assert.deepEqual(g.problems.map((p) => p.path), ["Entities/Muster Ventures/Loose idea.md"]);
  assert.throws(() => withDb(db, (d) => gaps(d, "Nobody")), /There are: Anna Muster, Muster Ventures/);
});

test("the assistant's tools, through the real server", async () => {
  const dir = mkdtempSync(join(tmpdir(), "aa-graph-mcp-"));
  made.push(dir);
  const { root } = writeDemo(dir);
  const state = join(dir, "state");
  mkdirSync(join(state, "graph"), { recursive: true });
  copyFileSync(join(dir, "relations.yaml"), join(state, "graph", "relations.yaml"));
  const client = new Client({ name: "test", version: "1" });
  const server = process.env.GRAPH_TEST_SERVER ?? new URL("../src/index.ts", import.meta.url).pathname;
  const env = { ...process.env, ADMIN_ASSISTANT_LOCAL_DRIVE: dir, ADMIN_ASSISTANT_STATE_DIR: state } as Record<string, string>;
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [server], env, stderr: "ignore" }));
  try {
    const call = async (name: string, args: Record<string, unknown>) => {
      const r = (await client.callTool({ name, arguments: args })) as { isError?: boolean; content: { text: string }[] };
      return { error: !!r.isError, text: r.content[0].text, data: r.isError ? undefined : JSON.parse(r.content[0].text) };
    };
    const tools = (await client.listTools()).tools.filter((t) => t.name.startsWith("graph_"));
    assert.deepEqual(tools.map((t) => [t.name, t.annotations?.readOnlyHint]), [["graph_related", true], ["graph_search", true], ["graph_gaps", true]]);

    const near = (await call("graph_related", { name: "Zahlenwerk", depth: 1 })).data;
    assert.equal(near.start.title, "Zahlenwerk Steuerberatung GmbH");
    assert.ok(near.connections.includes("1: Zahlenwerk Steuerberatung GmbH —CONTACT→ Tom Beispiel (Person) [proposed, see Parties/Zahlenwerk Steuerberatung GmbH.md]"));
    assert.match((await call("graph_related", { name: "meter reading" })).text, /Nothing found that is called/); // in a text, not a name

    // Two sessions at once, and a change to the notes seen by the next call.
    const twice = await Promise.all([call("graph_search", { text: "0099 887766" }), call("graph_search", { text: "Bibliothek" })]);
    assert.ok(twice.every((r) => !r.error));
    writeFileSync(join(root, "Entities/Anna Muster/Matters/Bibliothek/notes.md"), "---\ntype: Matter\ntitle: Bibliothek\nentity: Anna Muster\nmatter_status: info\n---\nFee collected by Inkasso Nord.\n");
    const mentioned = (await call("graph_related", { name: "Inkasso Nord", depth: 1, includeMentions: true })).data;
    assert.ok(mentioned.connections.some((c: string) => c.includes("Bibliothek")));
    assert.ok(mentioned.paths.includes("Entities/Anna Muster/Matters/Bibliothek"));

    const missing = (await call("graph_gaps", { entity: "Anna Muster" })).data;
    assert.ok(missing.findings["matter without notes.md"][0].startsWith("Entities/Anna Muster/Matters/Scans ohne Notiz"));
    assert.deepEqual(readdirSync(join(state, "graph")).sort(), ["graph.db", "relations.yaml"]); // no leftovers
  } finally {
    await client.close();
  }
});

test("reading texts", () => {
  assert.deepEqual(checkboxes("- [ ] **a**\n## Status before migration (2026-12-23)\n- [ ] b\n### Sub\n- [x] c\n## Now\n- [ ] d"), [
    { text: "a", done: false, old: false },
    { text: "b", done: false, old: true },
    { text: "c", done: true, old: true },
    { text: "d", done: false, old: false },
  ]);
  assert.deepEqual(pathReferences("[x](a%20b/notes.md) [w](https://x.y/z) `Matters/K7` `code` `Entities/<Name>/`").map((r) => r.target), ["a b/notes.md", "Matters/K7"]);
  assert.deepEqual(companyNames("Landlord: Beispiel Wohnen GmbH, not the Muster UG."), ["Beispiel Wohnen GmbH", "Muster UG"]);
  const shared = sharedNumbers(new Map([["a", "Meter 1ABC 0099 887766, tel. 030 1234567"], ["b", "1ABC0099887766 on 2026-12-24, tel. 030 1234567"], ["c", "2026-12-24"]]));
  assert.deepEqual(shared, [{ number: "1ABC0099887766", ids: ["a", "b"] }]);
  assert.ok(readFileSync(new URL("../../graph/ui.html", import.meta.url), "utf8").includes("innerHTML") === false); // contents only ever go in as text
});
