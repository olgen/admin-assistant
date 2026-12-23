import assert from "node:assert/strict";
import { test } from "node:test";
import { HISTORY_ONLY, addLogEntries, isDate, markOldStatus, matterRef, parseNote, updateFrontMatter, validateMatter } from "../src/matters.ts";

const NOTE = `---
type: Matter
title: Die Hausärzte
entity: Eugen Martin
matter_status: open # state
next_action: Pay 229,58 EUR
due: 2026-11-23
amount: 229.58
custom_key: keep me
---
# Die Hausärzte

---
Body with a rule above.
`;

test("reads fields and body", () => {
  const n = parseNote(NOTE);
  assert.equal(n.data.due, "2026-11-23");
  assert.equal(n.data.amount, 229.58);
  assert.ok(n.body.startsWith("# Die Hausärzte\n\n---\nBody"));
  assert.deepEqual(validateMatter(n.data), []);
});

test("changes only the named fields", () => {
  const out = updateFrontMatter(NOTE, { payment: "paid", due: null, amount: undefined });
  assert.ok(out.includes("custom_key: keep me") && out.includes("# state") && out.includes("payment: paid"));
  assert.ok(!out.includes("due:") && out.includes("amount: 229.58"));
  assert.equal(parseNote(out).body, parseNote(NOTE).body);
});

test("repeated updates don't grow the file; long text stays on one line", () => {
  const q = "Pay now: yes, or no? ".repeat(20).trim();
  const once = updateFrontMatter(NOTE, { question: q });
  assert.equal(updateFrontMatter(once, { question: q }), once);
  assert.equal(parseNote(once).data.question, q);
});

test("adds front matter to an old note without losing text", () => {
  const old = "# AOK\n\n## Status\nOpen.\n";
  const out = updateFrontMatter(old, { type: "Matter", title: "AOK" });
  assert.equal(parseNote(out).body.trim(), old.trim());
});

test("refuses to touch broken front matter", () => {
  assert.throws(() => updateFrontMatter("---\na: [1\n---\nx", { a: 1 }), /can't be read/);
});

test("reports problems", () => {
  assert.ok(validateMatter({ type: "Matter", title: "x", entity: "y", matter_status: "open" }).some((p) => p.includes("next_action")));
  assert.ok(validateMatter({ type: "Matter", title: "x", entity: "y", matter_status: "waiting" }).some((p) => p.includes("due")));
  assert.ok(validateMatter({ type: "Matter", title: "x", entity: "y", matter_status: "closed", question: "?" }).length === 1);
  assert.equal(isDate("2026-02-30"), false);
});

test("log is newest first and keeps existing text", () => {
  let log = addLogEntries("", [{ date: "2026-12-20", text: "a" }]);
  log = addLogEntries(log, [{ date: "2026-12-23", text: "c" }, { date: "2026-12-21", text: "b" }, { date: "2026-12-20", text: "a2\nmore" }]);
  assert.equal(log, "# Log\n\n## 2026-12-23\n\n- c\n\n## 2026-12-21\n\n- b\n\n## 2026-12-20\n\n- a\n- a2 more\n");
});

test("matter paths", () => {
  assert.deepEqual(matterRef("Entities/A B/Matters/AOK/notes.md"), { entity: "A B", matter: "AOK" });
  assert.throws(() => matterRef("Entities/A/Matters/.."));
  assert.throws(() => matterRef("Entities/A/profile.md"));
});

test("dashes at the end of a value don't end the front matter; empty front matter works", () => {
  assert.equal(parseNote("---\ntitle: a---\nx: 1\n---\nb").data.x, 1);
  assert.deepEqual(parseNote("---\n---\nb"), { hasFrontMatter: true, data: {}, body: "b" });
});

test("markOldStatus marks a migrated Status section once", () => {
  const note = "---\ntype: Matter\n---\n# X\n\n## Status before migration (2026-12-23)\n\n**OPEN:** 1 EUR\n";
  const marked = markOldStatus(note);
  assert.ok(marked.includes(`## Status before migration (2026-12-23)\n\n${HISTORY_ONLY}\n\n**OPEN:** 1 EUR\n`));
  assert.equal(markOldStatus(marked), marked);
});
