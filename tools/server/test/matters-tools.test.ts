import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, beforeEach, test } from "node:test";
import { resetLocalDrive } from "../src/local.ts";
import { GENERATED_MARKER, parseNote, today } from "../src/matters.ts";
import { matterClose, matterSuggestion, matterUpdate, mattersOverview, notesEdit } from "../src/matters-tools.ts";

// A fake "My Drive"; nothing here touches the real one.
let myDrive = "";
const made: string[] = [];
const root = () => join(myDrive, "Admin Assistant");
const file = (path: string) => join(root(), path);
const put = (path: string, content: string) => {
  mkdirSync(dirname(file(path)), { recursive: true });
  writeFileSync(file(path), content);
};
const get = (path: string) => readFileSync(file(path), "utf8");

beforeEach(() => {
  myDrive = mkdtempSync(join(tmpdir(), "aa-matters-"));
  made.push(myDrive);
  mkdirSync(file("Entities/Anna Muster/Matters"), { recursive: true });
  process.env.ADMIN_ASSISTANT_LOCAL_DRIVE = myDrive;
  resetLocalDrive();
});
after(() => made.forEach((d) => rmSync(d, { recursive: true, force: true })));

const P = "Entities/Anna Muster/Matters/Strom & Co (alt)";
const note = (fields: string, body = "# Body\n") => `---\ntype: Matter\nentity: Anna Muster\n${fields}\n---\n${body}`;
const openBill = (path = P, extra = "") =>
  put(`${path}/notes.md`, note(`title: Strom\nmatter_status: open\nnext_action: Pay it\nturn: user\ndue: 2030-01-02\namount: 10.1\npayment: unpaid\nquestion: Pay now?\ncustom: keep${extra}`));

test("overview sorts, counts and collects; bad notes never vanish", async () => {
  openBill();
  put("Entities/Anna Muster/Matters/Later/notes.md", note("title: Later\nmatter_status: open\nnext_action: x\namount: 0.2\npayment: prepared"));
  put("Entities/Anna Muster/Matters/Done/notes.md", note("title: Done\nmatter_status: closed"));
  put("Entities/Anna Muster/Matters/Broken/notes.md", "---\ntitle: [unclosed\n---\n");
  put("Entities/Anna Muster/Matters/Invalid/notes.md", note("title: Invalid\nmatter_status: waiting\ndue: soon\nquestion: Which?"));
  put("Entities/Anna Muster/Matters/No status/notes.md", note("title: Lost\nmatter_status: Open\npayment: unpaid"));
  put("Entities/Anna Muster/Matters/Old/notes.md", "# Old\n\n## Status\nopen\n");
  mkdirSync(file("Entities/Anna Muster/Matters/Folder notes/notes.md"), { recursive: true }); // unreadable
  mkdirSync(file("Entities/Anna Muster/Matters/Only documents"));

  const o = await mattersOverview();
  assert.equal(o.today, today());
  assert.deepEqual(o.counts, { open: 2, waiting: 1, closed: 1, info: 0 });
  assert.deepEqual(o.matters.map((m) => m.title), ["Strom", "Invalid", "Later"]);
  assert.ok((o.matters[0].daysLeft ?? 0) > 0);
  assert.deepEqual(o.questions.map((q) => [q.n, q.title]), [[1, "Strom"], [2, "Invalid"]]);
  assert.equal(o.toPay.total, 10.3);
  assert.deepEqual(o.toPay.items.map((i) => i.title), ["Strom", "Later", "Lost"]);
  assert.deepEqual(o.problems.map((p) => p.path.split("/").at(-1)), ["Broken", "Folder notes", "Invalid", "No status"]);
  assert.deepEqual(o.notMigrated, ["Entities/Anna Muster/Matters/Old"]);
  assert.equal((await mattersOverview({ include: "all" })).matters.length, 4);
  assert.equal((await mattersOverview({ entity: "anna muster" })).matters.length, 3);
  await assert.rejects(mattersOverview({ entity: "Nobody" }), /There are: Anna Muster/);
  assert.equal(existsSync(file("index.md")), false);
});

test("writeIndex: encoded links, closed last, hand-written index left alone", async () => {
  openBill(P, "\ndescription: The power bill.");
  put("Entities/Anna Muster/Matters/A done/notes.md", note("title: Done [x]\nmatter_status: closed"));
  put("Entities/Ben/Matters/Old/notes.md", "# Old\n");
  put("Entities/Ben/index.md", "# My own index\n");

  const o = await mattersOverview({ writeIndex: true, entity: "Anna Muster" });
  assert.deepEqual(o.index?.written, ["index.md", "Entities/Anna Muster/index.md"]);
  assert.equal(o.index?.skipped[0].path, "Entities/Ben/index.md");
  assert.equal(get("Entities/Ben/index.md"), "# My own index\n");
  const top = get("index.md");
  assert.ok(top.startsWith(`---\nokf_version: "0.2"\n---\n\n${GENERATED_MARKER}\n`));
  assert.ok(top.includes("* [Anna Muster: Strom](Entities/Anna%20Muster/Matters/Strom%20%26%20Co%20%28alt%29/notes.md) - The power bill."));
  assert.ok(top.indexOf("# Open") < top.indexOf("# Not migrated") && top.indexOf("# Not migrated") < top.indexOf("# Closed"));
  const own = get("Entities/Anna Muster/index.md");
  assert.ok(own.startsWith(GENERATED_MARKER));
  assert.ok(own.includes("* [Done \\[x\\]](Matters/A%20done/notes.md)"));

  const again = await mattersOverview({ writeIndex: true });
  assert.deepEqual(again.index?.written, []);
});

test("update creates a matter and a second update keeps the first", async () => {
  const first = await matterUpdate({ path: P, fields: { title: "Strom", matter_status: "open", next_action: "Read it" }, log: "Letter arrived" });
  assert.equal(first.status, "created");
  assert.equal(first.fields.entity, "Anna Muster");
  assert.equal(first.fields.checked, today());
  const second = await matterUpdate({ path: `${P}/notes.md`, fields: { amount: 5, next_action: null, matter_status: "info" }, log: "Earlier", logDate: "2020-01-01" });
  assert.equal(second.status, "updated");
  assert.equal(second.fields.title, "Strom");
  assert.equal("next_action" in second.fields, false);
  assert.ok(get(`${P}/notes.md`).includes("# Strom\n"));
  const log = get(`${P}/log.md`);
  assert.ok(log.indexOf("Letter arrived") < log.indexOf("## 2020-01-01") && log.includes("- Earlier"));

  await Promise.all([matterUpdate({ path: P, fields: { description: "d" } }), matterUpdate({ path: P, fields: { tags: ["t"] } })]);
  const n = parseNote(get(`${P}/notes.md`)).data;
  assert.equal(n.description, "d");
  assert.deepEqual(n.tags, ["t"]);
});

test("update refuses and writes nothing", async () => {
  openBill();
  const before = get(`${P}/notes.md`);
  await assert.rejects(matterUpdate({ path: P, fields: { matter_status: "closed" } }), /matter_close/);
  await assert.rejects(matterUpdate({ path: P, fields: { next_action: null, due: "tomorrow" } }), /due must be a date[\s\S]*needs next_action|needs next_action/);
  await assert.rejects(matterUpdate({ path: P, log: "x", logDate: "1.1.2030" }), /logDate/);
  await assert.rejects(matterUpdate({ path: "Entities/Anna Muster", fields: {} }), /Not a matter folder/);
  await assert.rejects(matterUpdate({ path: `${P}/Letters`, fields: {} }), /Not a matter folder/);
  assert.equal(get(`${P}/notes.md`), before);
  assert.equal(existsSync(file(`${P}/log.md`)), false);

  put("Entities/Anna Muster/Matters/Old/notes.md", "# Old\n");
  await assert.rejects(matterUpdate({ path: "Entities/Anna Muster/Matters/Old", fields: { title: "Old", matter_status: "info" } }), /migration/);
  assert.equal(get("Entities/Anna Muster/Matters/Old/notes.md"), "# Old\n");
  await assert.rejects(matterUpdate({ path: "Entities/Anna Muster/Matters/New", fields: { title: "New" } }), /matter_status/);
  await assert.rejects(matterUpdate({ path: "Entities/Nobody/Matters/New", fields: { title: "New", matter_status: "info" } }), /no entity folder/);
  assert.equal(existsSync(file("Entities/Nobody")), false);
});

test("a failing log entry is reported, the note stays written", async () => {
  openBill();
  mkdirSync(file(`${P}/log.md`));
  const r = await matterUpdate({ path: P, fields: { payment: "prepared" }, log: "x" });
  assert.match((r as unknown as { logError: string }).logError, /note WAS written, but the log entry FAILED/);
  assert.equal(parseNote(get(`${P}/notes.md`)).data.payment, "prepared");
});

for (const [kind, detail, by, payment] of [
  ["bank", "tx-123", "process:admin-assistant", "paid"],
  ["user", "I paid it", "human:user", "paid"],
  ["document", "Receipt (1).pdf", "process:admin-assistant", "unpaid"],
] as const) {
  test(`close with ${kind} evidence`, async () => {
    openBill();
    put(`${P}/Receipt (1).pdf`, "pdf");
    const r = await matterClose({ path: P, evidence: { kind, detail }, log: "All done" });
    const n = parseNote(get(`${P}/notes.md`)).data as any;
    assert.equal(n.matter_status, "closed");
    for (const k of ["next_action", "turn", "due", "question"]) assert.equal(k in n, false, k);
    assert.equal(n.payment, payment);
    assert.equal(n.custom, "keep");
    assert.equal(n.verified[0].by, by);
    assert.match(n.verified[0].at, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/);
    assert.equal("warning" in r, kind === "document");
    const log = get(`${P}/log.md`);
    assert.ok(log.includes("All done. Closed. Evidence: "));
    assert.ok(log.includes(kind === "document" ? "[Receipt (1).pdf](Receipt%20%281%29.pdf)" : detail));
    await assert.rejects(matterClose({ path: P, evidence: { kind, detail } }), /closed already/);
  });
}

test("close refuses without real evidence", async () => {
  openBill();
  const before = get(`${P}/notes.md`);
  for (const detail of ["nope.pdf", "../Strom & Co (alt)/notes.md", "notes.md", " "]) {
    await assert.rejects(matterClose({ path: P, evidence: { kind: "document", detail } }), /not closed|empty/);
  }
  assert.equal(get(`${P}/notes.md`), before);
  await assert.rejects(matterClose({ path: "Entities/Anna Muster/Matters/None", evidence: { kind: "user", detail: "done" } }), /no note/);
});

test("payment suggestion: folder path, plain name, unknown, not migrated", async () => {
  openBill();
  const paid = { how: "bank" as const, date: "2030-01-01", detail: "tx-1", line: "Paid." };
  for (const matter of [P, `${P}/notes.md`, "strom & co (alt)"]) {
    const s = (await matterSuggestion(matter, paid)) as any;
    assert.equal(s.matter_close.path, P);
    assert.equal(s.matter_close.evidence.kind, "bank");
    assert.deepEqual(s.matter_update.fields, { payment: "paid" });
  }
  assert.match((await matterSuggestion("Water", paid)).note, /No matter folder/);
  put("Entities/Ben/Matters/Strom & Co (alt)/notes.md", "# x\n");
  assert.match((await matterSuggestion("Strom & Co (alt)", paid)).note, /Several matters/);
  assert.match((await matterSuggestion("Entities/Ben/Matters/Strom & Co (alt)", paid)).note, /not migrated/);
  assert.equal(parseNote(get(`${P}/notes.md`)).data.payment, "unpaid");
});

test("checked changes only when given; changes and folders without a note are listed", async () => {
  openBill(P, "\nchecked: 2020-01-01");
  mkdirSync(file("Entities/Anna Muster/Matters/Only documents"));
  const r = await matterUpdate({ path: P, fields: { question: null }, log: "User said: later" });
  assert.equal(r.fields.checked, "2020-01-01");
  const o = await mattersOverview({ changedSince: today() });
  assert.deepEqual(o.changed?.map((c) => c.path), [P]);
  assert.deepEqual(o.withoutNote, ["Entities/Anna Muster/Matters/Only documents"]);
  assert.deepEqual((await mattersOverview({ changedSince: "2999-01-01" })).changed, []);
  assert.equal((await mattersOverview()).changed, undefined);
  await assert.rejects(mattersOverview({ changedSince: "yesterday" }), /changedSince/);
});

test("a deadline sorts before a later date, and closing removes it", async () => {
  openBill();
  put("Entities/Anna Muster/Matters/Cancel/notes.md", note("title: Cancel\nmatter_status: waiting\ndue: 2031-01-01\ndeadline: 2029-01-01"));
  const o = await mattersOverview();
  assert.deepEqual(o.matters.map((m) => m.title), ["Cancel", "Strom"]);
  assert.equal(o.matters[0].deadline, "2029-01-01");
  const r = await matterClose({ path: "Entities/Anna Muster/Matters/Cancel", evidence: { kind: "user", detail: "cancelled" } });
  assert.equal("deadline" in r.fields, false);
});

test("unticked tasks are listed, those from before the migration are not", async () => {
  const body = "# Strom\n\n- [ ] Compare the **meter** reading\n- [x] File the reminder\n\n## Status before migration (2029-12-01)\n\n- [ ] Ask for the 2027 bill\n\n### Tasks\n\n- [ ] Call them\n\n## Later\n\n* [ ] Change the tariff\n";
  put(`${P}/notes.md`, note("title: Strom\nmatter_status: open\nnext_action: Pay it", body));
  put("Entities/Anna Muster/Matters/Done/notes.md", note("title: Done\nmatter_status: closed", "- [ ] Left over\n"));
  put("Entities/Anna Muster/Matters/Plain/notes.md", note("title: Plain\nmatter_status: open\nnext_action: x\ndue: 2030-01-01"));
  const { matters } = await mattersOverview();
  assert.deepEqual(matters.map((m) => [m.title, m.tasks]), [["Plain", undefined], ["Strom", ["Compare the meter reading", "Change the tariff"]]]);
  const all = (await mattersOverview({ include: "all" })).matters;
  assert.deepEqual(all.find((m) => m.title === "Done")?.tasks, ["Left over"]);
});

test("notes_edit changes only the passages named, all or none, never the fields", async () => {
  const path = `${P}/notes.md`;
  put(path, note("title: Strom\nmatter_status: info", "## Tasks\n- [ ] Call\n- [ ] Pay $& 10\n"));
  const before = get(path);
  await notesEdit(path, [{ old: "- [ ] Call\n", new: "- [x] Call\n- [ ] Cost $& $1\n" }]);
  assert.equal(get(path), before.replace("- [ ] Call\n", () => "- [x] Call\n- [ ] Cost $& $1\n"));

  const now = get(path);
  await assert.rejects(notesEdit(path, [{ old: "- [x] Call", new: "gone" }, { old: "nowhere", new: "" }]), /edit 2 .*is not in/);
  await assert.rejects(notesEdit(path, [{ old: "- [ ]", new: "- [x]" }]), /occurs 2 times/);
  await assert.rejects(notesEdit(path, [{ old: "matter_status: info", new: "matter_status: closed" }]), /matter_update/);
  await assert.rejects(notesEdit(path, [{ old: "---\n## Tasks", new: "due: 2030-01-01\n---\n## Tasks" }]), /matter_update/);
  await assert.rejects(notesEdit(`${P}/none.md`, [{ old: "a", new: "b" }]), /There is no note/);
  await assert.rejects(notesEdit("../outside.md", [{ old: "a", new: "b" }]));
  put("index.md", `${GENERATED_MARKER}\n# Index\n`);
  await assert.rejects(notesEdit("index.md", [{ old: "# Index", new: "# Mine" }]), /generated/);
  assert.equal(get(path), now);
});
