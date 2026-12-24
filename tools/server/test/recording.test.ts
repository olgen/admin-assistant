import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, beforeEach, test } from "node:test";

const state = mkdtempSync(join(tmpdir(), "aa-recording-state-"));
process.env.ADMIN_ASSISTANT_STATE_DIR = state; // before the modules read it
const { resetLocalDrive } = await import("../src/local.ts");
const { matterUpdate, noteUpdate } = await import("../src/matters-tools.ts");
const { parseNote } = await import("../src/matters.ts");
const { amountIn, quoteIn, withLinks } = await import("../src/recording.ts");
const { liveStore, sync, withStore } = await import("../src/text-store.ts");

const made = [state];
after(() => made.forEach((d) => rmSync(d, { recursive: true, force: true })));

let myDrive: string;
const file = (path: string) => join(myDrive, "Admin Assistant", path);
const put = (path: string, content = `content of ${path}`) => {
  mkdirSync(dirname(file(path)), { recursive: true });
  writeFileSync(file(path), content);
};
beforeEach(() => {
  myDrive = mkdtempSync(join(tmpdir(), "aa-recording-"));
  made.push(myDrive);
  process.env.ADMIN_ASSISTANT_LOCAL_DRIVE = myDrive;
  resetLocalDrive();
  rmSync(join(state, "text"), { recursive: true, force: true });
  rmSync(join(state, "filed"), { recursive: true, force: true });
  put(`${P}/notes.md`, "---\ntype: Matter\ntitle: Stadtstrom\nentity: Anna Muster\nmatter_status: info\n---\n# Stadtstrom\n");
});

const P = "Entities/Anna Muster/Matters/Stadtstrom";
const BILL = "2026-12-01 Stadtstrom Rechnung (Ablesung).pdf";
const TEXT = "Stadtstrom GmbH\nVertragsnummer 1ABC 0099\n887766\nRechnungsbetrag: 1.234,50 EUR\nzahlbar bis 15.01.2027";

/** Give a filed document its text, as if it had been read before. */
async function known(path: string, text: string) {
  const store = liveStore()!;
  await sync(store);
  const sum = createHash("sha256").update(readFileSync(file(path))).digest("hex");
  withStore(store, (db) => {
    db.prepare("insert into texts (checksum, text, squashed, fetched_at) values (?, ?, '', '')").run(sum, text);
    db.prepare("update files set checksum = ? where path = ?").run(sum, `Admin Assistant/${path}`);
  });
}

const log = () => (existsSync(file(`${P}/log.md`)) ? readFileSync(file(`${P}/log.md`), "utf8") : "");

test("documents are linked in the log, and quotes and amount are checked", async () => {
  put(`${P}/${BILL}`);
  await known(`${P}/${BILL}`, TEXT);
  const r: any = await matterUpdate({
    path: P,
    fields: { matter_status: "open", next_action: "Pay", amount: 1234.5, payment: "unpaid" },
    log: "Bill for December.",
    logDate: "2026-12-02",
    documents: [{ file: BILL, quotes: ["Vertragsnummer 1ABC 0099 887766", "Rechnungsbetrag 1.234,50 EUR"] }],
  });
  assert.equal(r.warning, undefined);
  assert.equal(r.notChecked, undefined);
  assert.match(log(), /^- Bill for December: \[2026-12-01 Stadtstrom Rechnung \(Ablesung\)\.pdf\]\(2026-12-01%20Stadtstrom%20Rechnung%20%28Ablesung%29\.pdf\)$/m);
});

test("a quote that isn't in the document stops everything", async () => {
  put(`${P}/${BILL}`);
  await known(`${P}/${BILL}`, TEXT);
  const before = readFileSync(file(`${P}/notes.md`), "utf8");
  await assert.rejects(matterUpdate({ path: P, fields: { description: "new" }, log: "x", documents: [{ file: BILL, quotes: ["zahlbar bis 15.02.2027"] }] }), /Nothing was written[\s\S]*zahlbar bis 15\.02\.2027/);
  await assert.rejects(matterUpdate({ path: P, log: "x", documents: [{ file: BILL, quotes: ["EUR"] }] }), /too short to check/);
  await assert.rejects(matterUpdate({ path: P, log: "x", documents: [{ file: "missing.pdf" }] }), /no file "missing\.pdf"[\s\S]*Nothing was written/);
  assert.deepEqual([readFileSync(file(`${P}/notes.md`), "utf8"), log()], [before, ""]);
});

test("an amount the document doesn't show is a warning; missing text is reported", async () => {
  put(`${P}/${BILL}`);
  const unread: any = await matterUpdate({ path: P, documents: [{ file: BILL, quotes: ["Rechnungsbetrag"] }] });
  assert.match(unread.notChecked, /No stored text yet/);
  assert.match(log(), /- Filed \[2026-12-01/);
  await known(`${P}/${BILL}`, TEXT);
  const r: any = await matterUpdate({ path: P, fields: { amount: 1243.5 }, log: "Corrected", documents: [{ file: BILL }] });
  assert.match(r.warning, /1243\.50 is not in the text/);
});

test("amounts, quotes and links in detail", () => {
  for (const t of ["1.234,50 EUR", "1234.50", "1 234,50 €", "EUR 1,234.50"]) assert.ok(amountIn(t, 1234.5), t);
  for (const t of ["11.234,50", "1.234,505", "1.234,51"]) assert.ok(!amountIn(t, 1234.5), t);
  for (const t of ["64 EUR", "64,00", "64,- €"]) assert.ok(amountIn(t, 64), t);
  for (const t of ["64,50", "164 EUR", "64.000", "3.64"]) assert.ok(!amountIn(t, 64), t);
  assert.ok(quoteIn("Zähler-\nnummer:  1ABC 0099\n887766", "Zählernummer 1ABC0099887766"));
  assert.ok(!quoteIn("Betrag 84,20", "Betrag 84,30"));
  const a = { name: "a b.pdf", link: "[a b.pdf](a%20b.pdf)" };
  assert.equal(withLinks("Notice (`a b.pdf`) came.", [a]), "Notice ([a b.pdf](a%20b.pdf)) came.");
  assert.equal(withLinks("See [notice](a%20b.pdf).", [a]), "See [notice](a%20b.pdf).");
});

// ---- relations

const N = "Entities/Anna Muster/Matters/Netz";
const relationsIn = (path: string) => parseNote(readFileSync(file(path), "utf8")).data["x-aa-relations"] as any[];

test("relations: stated with a found quote, proposed without, confirmed only by an answer", async () => {
  put(`${P}/${BILL}`);
  await known(`${P}/${BILL}`, `${TEXT}\nWir vertreten die Stadtstrom GmbH`);
  put("Entities/Muster Ventures/profile.md", "---\ntype: Profile\ntitle: Muster Ventures UG (haftungsbeschränkt)\n---\n# M\n");
  put(`${N}/notes.md`, "---\ntype: Matter\ntitle: Netz\nentity: Anna Muster\nmatter_status: info\n---\n");
  const r: any = await matterUpdate({
    path: P,
    log: "Collector",
    documents: [{ file: BILL }],
    relations: [
      { type: "COLLECTED_BY", to: "Inkasso Nord", quote: "Wir vertreten die Stadtstrom GmbH" },
      { type: "ABOUT", to: "muster ventures UG" },
      { type: "PART_OF", to: N },
    ],
  });
  assert.deepEqual(Object.values(r.relations), ["added (stated)", "added (proposed)", "added (proposed)"]);
  assert.equal(r.fields["x-aa-relations"], undefined);
  assert.deepEqual(relationsIn(`${P}/notes.md`).map((x) => [x.to, x.status]), [
    ["Inkasso Nord", "stated"],
    ["/Entities/Muster%20Ventures/profile.md", "proposed"],
    ["/Entities/Anna%20Muster/Matters/Netz/notes.md", "proposed"],
  ]);
  assert.equal(relationsIn(`${P}/notes.md`)[0].source, "2026-12-01%20Stadtstrom%20Rechnung%20%28Ablesung%29.pdf");

  // The user's answers win, and stay.
  await matterUpdate({ path: P, relations: [{ type: "ABOUT", to: "Muster Ventures", answer: "no" }, { type: "COLLECTED_BY", to: "Inkasso Nord", answer: "yes" }] });
  const again: any = await matterUpdate({ path: P, relations: [{ type: "ABOUT", to: "Muster Ventures" }, { type: "COLLECTED_BY", to: "inkasso nord" }, { type: "COLLECTED_BY", to: "Inkasso Nord", until: "2027" }] });
  assert.match(again.relations["ABOUT → Entities/Muster Ventures/profile.md"], /said no/);
  const [collector, about] = relationsIn(`${P}/notes.md`);
  assert.deepEqual([collector.status, collector.by, collector.quote, collector.until], ["confirmed", "human:user", "Wir vertreten die Stadtstrom GmbH", "2027"]);
  assert.equal(about.status, "rejected");
  assert.equal(relationsIn(`${P}/notes.md`).length, 3);
});

test("relations: a wrong quote, an unknown note or itself writes nothing", async () => {
  put(`${P}/${BILL}`);
  await known(`${P}/${BILL}`, TEXT);
  const before = readFileSync(file(`${P}/notes.md`), "utf8");
  const bad = (relation: any, why: RegExp) => assert.rejects(matterUpdate({ path: P, log: "x", relations: [relation] }), why);
  await bad({ type: "COLLECTED_BY", to: "Inkasso Nord", file: BILL, quote: "Wir vertreten die Stadtstrom" }, /is not in the text[\s\S]*Nothing was written/);
  await bad({ type: "COLLECTED_BY", to: "Inkasso Nord", quote: "Wir vertreten" }, /which document/);
  await bad({ type: "PART_OF", to: "Entities/Anna Muster/Matters/Nowhere" }, /no note at/);
  await bad({ type: "PART_OF", to: "/Parties/Nobody.md" }, /no note at/);
  await bad({ type: "PART_OF", to: P }, /itself/);
  assert.deepEqual([readFileSync(file(`${P}/notes.md`), "utf8"), log()], [before, ""]);
});

test("relations of a party or an entity: the party's note is created, and used by name", async () => {
  const made: any = await noteUpdate({ path: "Parties/Stadtstrom GmbH", relations: [{ type: "CONTACT", to: "Tom Beispiel", kind: "Person", answer: "yes" }] });
  assert.equal(made.status, "created");
  assert.match(readFileSync(file("Parties/Stadtstrom GmbH.md"), "utf8"), /^---\ntype: Organisation\ntitle: Stadtstrom GmbH\n/);
  await matterUpdate({ path: P, relations: [{ type: "COUNTERPARTY", to: "stadtstrom gmbh" }] });
  assert.equal(relationsIn(`${P}/notes.md`)[0].to, "/Parties/Stadtstrom%20GmbH.md");
  await assert.rejects(noteUpdate({ path: "Parties/Stadtstrom GmbH", log: "x", relations: [{ type: "BANK", to: "Bank" }] }), /not a matter/);
  await assert.rejects(noteUpdate({ path: "Entities/Nobody", relations: [{ type: "BANK", to: "Bank" }] }), /no note at/);
});

// ---- the reminder

const HOOK = process.env.RECORD_TEST_HOOK ?? new URL("../../../.claude/hooks/record-filed.mjs", import.meta.url).pathname;
function hook(input: Record<string, unknown>, session = "s1"): any {
  const out = execFileSync(process.execPath, [HOOK], { input: JSON.stringify({ session_id: session, ...input }), encoding: "utf8", env: { ...process.env, ADMIN_ASSISTANT_LOCAL_DRIVE: myDrive, ADMIN_ASSISTANT_STATE_DIR: state } });
  return out ? JSON.parse(out) : undefined;
}
const filed = (title: string, folder = P, session = "s1") =>
  hook({ hook_event_name: "PostToolUse", tool_name: "mcp__admin-assistant__drive_file", tool_response: [{ type: "text", text: JSON.stringify({ filed: 1, results: [{ ok: true, id: "1", title, folder }] }) }] }, session);
const shell = (command: string) => hook({ hook_event_name: "PostToolUse", tool_name: "Bash", tool_input: { command }, tool_response: {} });
const stop = (session = "s1", active = false) => hook({ hook_event_name: "Stop", stop_hook_active: active }, session);

test("a filed document nobody recorded is named once, and only in its session", () => {
  assert.equal(stop(), undefined);
  put(`${P}/${BILL}`);
  filed(BILL);
  assert.equal(stop("other"), undefined);
  assert.equal(stop("s1", true), undefined);
  const r = stop();
  assert.equal(r.decision, "block");
  assert.ok(r.reason.includes(`- ${P}/${BILL}`));
  assert.equal(stop(), undefined);
  assert.equal(statSync(join(state, "filed", "s1.json")).mode & 0o777, 0o600);
});

test("recorded documents are fine: linked by matter_update, or in an Expenses index", async () => {
  put(`${P}/${BILL}`);
  filed(BILL);
  await matterUpdate({ path: P, log: "Bill", documents: [{ file: BILL }] });
  const expenses = "Entities/Muster Ventures/02 Finance/Expenses/2026";
  put(`${expenses}/2026-12-03 Büro 12.00 EUR.pdf`);
  put(`${expenses}/index.md`, "| 2026-12-03 | Büro | | 12.00 | EUR | | 2026-12-03 Büro 12.00 EUR.pdf | scan | unknown |".normalize("NFD"));
  filed("2026-12-03 Büro 12.00 EUR.pdf", expenses);
  assert.equal(stop(), undefined);
});

test("cp and mv into the assistant folder count, copying out doesn't", () => {
  for (const n of ["a b.pdf", "c.pdf", "d.pdf", "out.pdf"]) put(`${P}/${n}`);
  shell(`D="${file(P)}"; cp -n "/tmp/x/a b.pdf" "$D/" && mv /tmp/old.pdf "\${D}/c.pdf"`);
  shell(`cp /tmp/d.pdf ${file(P).replace(/ /g, "\\ ")}`);
  shell(`cp "${file(P)}/out.pdf" /tmp/`);
  shell("ls /tmp");
  const { reason } = stop();
  for (const n of ["a b.pdf", "c.pdf", "d.pdf"]) assert.ok(reason.includes(`- ${P}/${n}`), n);
  assert.ok(!reason.includes("out.pdf"));
});

test("a document renamed afterwards counts under its new name only", () => {
  put(`${P}/scan1.pdf`);
  filed("scan1.pdf");
  renameSync(file(`${P}/scan1.pdf`), file(`${P}/${BILL}`));
  assert.equal(stop(), undefined);
  filed(BILL);
  assert.equal(stop().reason.match(/^- /gm).length, 1);
});
