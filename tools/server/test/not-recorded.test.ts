import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { GENERATED_MARKER, today } from "../src/matters.ts";
import { checkRecorded, type CheckOptions } from "../src/not-recorded.ts";

const made: string[] = [];
after(() => made.forEach((d) => rmSync(d, { recursive: true, force: true })));

const M = "Entities/Anna Muster/Matters/Stadtstrom";
const NOTE = "---\ntype: Matter\ntitle: Stadtstrom\nentity: Anna Muster\nmatter_status: open\nnext_action: Pay\n---\n# Stadtstrom\n";

/** An invented assistant folder. A file's content stands for its Drive ID, so the ID survives a move. */
function sample() {
  const dir = mkdtempSync(join(tmpdir(), "aa-not-recorded-"));
  made.push(dir);
  const root = join(dir, "Admin Assistant");
  const abs = (path: string) => join(root, path);
  const put = (path: string, content = `id of ${path}`) => {
    mkdirSync(dirname(abs(path)), { recursive: true });
    writeFileSync(abs(path), content);
  };
  const move = (from: string, to: string) => {
    mkdirSync(dirname(abs(to)), { recursive: true });
    renameSync(abs(from), abs(to));
  };
  const opts: CheckOptions = {
    graph: { root, db: join(dir, "state", "graph.db") },
    file: join(dir, "state", "documents-before.json"),
    ids: async (paths) => new Map(paths.map((p) => [p, readFileSync(abs(p), "utf8")] as const).filter(([, id]) => id !== "not uploaded")),
  };
  const check = async (entity?: string) => (await checkRecorded(opts, entity))?.documents.map((d) => d.split("/").at(-1)) ?? [];
  put(`${M}/notes.md`, NOTE);
  return { dir, root, abs, put, move, opts, check };
}

test("a dropped document is listed until it is recorded; older ones never are", async () => {
  const s = sample();
  s.put(`${M}/2025-01-01 Old letter.pdf`);
  assert.deepEqual(await s.check(), []); // the first run
  assert.deepEqual(await s.check(), []);
  assert.equal(statSync(s.opts.file).mode & 0o777, 0o600);

  s.put(`${M}/2026-12-20 Stadtstrom Rechnung.pdf`);
  s.put("Entities/Muster Ventures/01 Legal/Vertrag.docx");
  assert.deepEqual(await checkRecorded(s.opts), {
    count: 2,
    since: today(),
    documents: [`${M}/2026-12-20 Stadtstrom Rechnung.pdf`, "Entities/Muster Ventures/01 Legal/Vertrag.docx"],
  });
  assert.deepEqual(await s.check("anna muster"), ["2026-12-20 Stadtstrom Rechnung.pdf"]);

  s.put(`${M}/log.md`, "# Log\n\n## 2026-12-21\n\n- Bill: [Rechnung](2026-12-20%20Stadtstrom%20Rechnung.pdf)\n");
  s.put("Entities/Muster Ventures/profile.md", "# Muster Ventures\n\nLease: Vertrag.docx\n");
  assert.deepEqual(await s.check(), []);
});

test("an old document that is moved or renamed stays old; a new file at an old path is new", async () => {
  const s = sample();
  s.put(`${M}/Scan.pdf`, "id-1");
  s.put(`${M}/Late.pdf`, "not uploaded");
  await s.check();
  s.move(`${M}/Scan.pdf`, "Entities/Anna Muster/Matters/Netz/2025-02-02 Netz Brief.pdf");
  s.put(`${M}/Late.pdf`, "id-2"); // the upload finished after the first run
  assert.deepEqual(await s.check(), []);
  s.put(`${M}/Scan.pdf`, "id-3");
  assert.deepEqual(await s.check(), ["Scan.pdf"]);
});

test("what counts as named", async () => {
  const s = sample();
  await s.check();
  const X = "Entities/Muster Ventures/02 Finance/Expenses/2026";
  s.put(`${X}/2026-12-03 Büro 12.00 EUR.pdf`);
  s.put(`${X}/index.md`, "| 2026-12-03 | Büro | | 12.00 | EUR | | 2026-12-03 Büro 12.00 EUR.pdf | scan | unknown |".normalize("NFD"));
  s.put(`${M}/2026-12-01 Stadtstrom Rechnung 2.pdf`);
  s.put(`${M}/Letters/Brief an Stadtstrom.pdf`);
  s.put(`${M}/log.md`, "# Log\n\n## 2026-12-21\n\n- Filed 2026-12-01 Stadtstrom Rechnung 2.pdf, letters are in `Letters/`\n");
  assert.deepEqual(await s.check(), ["Brief an Stadtstrom.pdf"]); // its folder is named, the letter isn't

  // Names that only occur inside a longer one, and a name another matter uses too.
  s.put(`${M}/2026-12-01 Stadtstrom Rechnung.pdf`);
  s.put(`${M}/Rechnung 2.pdf`);
  s.put(`${M}/Zähler.jpg`);
  s.put("Entities/Anna Muster/Matters/Netz/Zähler.jpg");
  s.put("Entities/Anna Muster/Matters/Netz/log.md", "# Log\n\n## 2026-12-21\n\n- Photo: Zähler.jpg\n");
  assert.deepEqual((await s.check()).sort(), ["2026-12-01 Stadtstrom Rechnung.pdf", "Brief an Stadtstrom.pdf", "Rechnung 2.pdf", "Zähler.jpg"]);
  assert.ok((await checkRecorded(s.opts))!.documents.includes(`${M}/Zähler.jpg`));

  // Not documents, and lists the assistant makes itself.
  for (const f of ["bank.csv", "~$Brief.docx"]) s.put(`${M}/${f}`);
  s.put("Entities/Anna Muster/index.md", `${GENERATED_MARKER}\n\n* Rechnung 2.pdf\n`);
  s.put("brief-state.md", "Rechnung 2.pdf\n");
  assert.equal((await s.check()).length, 4);
});

test("a long list is cut but counted; a broken list is not started over", async () => {
  const s = sample();
  await s.check();
  for (let i = 0; i < 25; i++) s.put(`${M}/Foto ${i}.png`);
  const r = await checkRecorded(s.opts);
  assert.deepEqual([r?.count, r?.documents.length], [25, 20]);
  // Another account's folder gets a list of its own.
  const other = sample();
  assert.equal(await checkRecorded({ ...other.opts, file: s.opts.file }), undefined);
  assert.equal((await checkRecorded(s.opts))?.count, 25);
  writeFileSync(s.opts.file, "{");
  await assert.rejects(checkRecorded(s.opts), /can't be read/);
  assert.equal(readFileSync(s.opts.file, "utf8"), "{");
});

test("matters_overview through the real server: dropped, listed, recorded", async () => {
  const s = sample();
  const state = join(s.dir, "server-state");
  s.put(`${M}/2025-01-01 Old letter.pdf`);
  const client = new Client({ name: "test", version: "1" });
  const env = { ...process.env, ADMIN_ASSISTANT_LOCAL_DRIVE: s.dir, ADMIN_ASSISTANT_STATE_DIR: state } as Record<string, string>;
  const server = process.env.GRAPH_TEST_SERVER ?? new URL("../src/index.ts", import.meta.url).pathname;
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [server], env, stderr: "ignore" }));
  try {
    const call = async (name: string, args: Record<string, unknown> = {}) =>
      JSON.parse(((await client.callTool({ name, arguments: args })) as { content: { text: string }[] }).content[0].text);
    assert.equal((await call("matters_overview")).notRecorded, undefined);
    s.put(`${M}/2026-12-20 Mahnung.pdf`);
    // Every overview says so, not only the first.
    for (let i = 0; i < 2; i++) assert.deepEqual((await call("matters_overview")).notRecorded.documents, [`${M}/2026-12-20 Mahnung.pdf`]);
    assert.equal(existsSync(join(state, "text")), false); // doesn't switch the text store on
    await call("matter_update", { path: M, log: "Reminder", documents: [{ file: "2026-12-20 Mahnung.pdf" }] });
    assert.equal((await call("matters_overview")).notRecorded, undefined);

    // A broken check is reported and doesn't cost the overview.
    writeFileSync(join(state, "documents-before.json"), "{");
    const broken = await call("matters_overview");
    assert.match(broken.notRecorded.problem, /can't be read/);
    assert.equal(broken.matters.length, 1);
    assert.deepEqual(readdirSync(join(s.root)).sort(), ["Entities"]);
  } finally {
    await client.close();
  }
});
