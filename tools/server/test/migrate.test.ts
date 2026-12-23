import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, beforeEach, test } from "node:test";

const root = mkdtempSync(join(tmpdir(), "migrate-test-"));
process.env.ADMIN_ASSISTANT_LOCAL_DRIVE = join(root, "My Drive");
process.env.ADMIN_ASSISTANT_STATE_DIR = join(root, "state");
const assistant = join(root, "My Drive", "Admin Assistant");

const drive = await import("../src/drive.ts");
const { migrateNotes, migrationPlan } = await import("../src/migrate-tools.ts");
const { parseNote, today } = await import("../src/matters.ts");
type NotesIO = import("../src/migrate-tools.ts").NotesIO;

const MATTER = "Entities/Anna Muster/Matters/Stadtwerke";
const NOTE = `${MATTER}/notes.md`;
const OLD = `# Stadtwerke: electricity

Contact: Stadtwerke Beispiel, mail@example.org
References: contract 000111
## Status (as of 2026-03-05)
Invoice of 41,50 EUR is open, due 2026-03-20.
Old line: nothing to do.
### Questions for the user
- Pay now?

## Findings
- Meter number 42.

## History (from the letters)
- 2026-03-01 Invoice received, file a.pdf
- 2026-01-15: Price letter:
  - new price from April
    with a long explanation

  and a second paragraph.
- 2026-03-01 Invoice received, file a.pdf
- 2026-02-10, 02-20 two reminders
- 2025-01 Contract confirmation
- Undated: welcome letter
2026-02-01 Phoned them
(files: b.pdf, c.pdf)

## Questions for Eugen
Which account?
`;
const PROFILE = "Entities/Anna Muster/profile.md";
const PROFILE_OLD = "# Anna Muster\n\nAddress: Beispielweg 1\n";
const FIELDS = { title: "Stadtwerke", matter_status: "open", next_action: "Pay 41,50 EUR", due: "2026-03-20", amount: 41.5, payment: "unpaid" };

const file = (p: string) => join(assistant, p);
const put = (p: string, text: string) => {
  mkdirSync(dirname(file(p)), { recursive: true });
  writeFileSync(file(p), text);
};
const get = (p: string) => readFileSync(file(p), "utf8");
const archived = (p: string) => `Archive/notes-before-migration-${today()}/${p}`;
const nonEmpty = (t: string) => t.split("\n").map((l) => l.trim()).filter(Boolean);
const count = (text: string, part: string) => text.split(part).length - 1;

const io: NotesIO = {
  list: (p) => drive.notesList(p),
  read: async (p) => (await drive.notesRead(p)).content,
  write: (p, c) => drive.notesWrite(p, c),
};

beforeEach(() => {
  rmSync(assistant, { recursive: true, force: true });
  put(NOTE, OLD);
  put(PROFILE, PROFILE_OLD);
  mkdirSync(file("Entities/Anna Muster/Matters/Empty"), { recursive: true });
});
after(() => rmSync(root, { recursive: true, force: true }));

/** Every non-empty line is in the new files; a dated line with its date as the day heading. */
function assertNothingLost(original: string, ...texts: string[]) {
  const all = texts.join("\n");
  for (const line of nonEmpty(original)) {
    if (line === "## History" || all.includes(line)) continue;
    const m = /^(?:- )?(\d{4}-\d{2}-\d{2}):? +(.*)$/.exec(line);
    assert.ok(m && all.includes(`## ${m[1]}`) && all.includes(m[2]), `lost: ${line}`);
  }
}

test("plan lists old notes, empty folders and profiles", async () => {
  const plan = (await migrationPlan(undefined, io)) as any;
  assert.equal(plan.notes.length, 1);
  const n = plan.notes[0];
  assert.equal(n.path, NOTE);
  assert.ok(n.status.includes("nothing to do") && n.status.includes("Pay now?"));
  assert.ok(n.questions.includes("Which account?"));
  assert.equal(n.historyEntries, 5);
  assert.deepEqual(n.undatedLines, ["- 2025-01 Contract confirmation", "- Undated: welcome letter"]);
  assert.equal(n.logExists, false);
  assert.deepEqual(plan.foldersWithoutNotes, ["Entities/Anna Muster/Matters/Empty"]);
  assert.equal(plan.profiles[0].path, PROFILE);
});

test("dry run is the default and writes nothing", async () => {
  const r = await migrateNotes([{ path: NOTE, fields: FIELDS }], undefined, io);
  assert.equal(r.results[0].status, "would migrate");
  assert.equal(get(NOTE), OLD);
  assert.ok(!existsSync(file("Archive")) && !existsSync(file(`${MATTER}/log.md`)));
});

test("migrates without losing a line, keeps the original, and skips on a rerun", async () => {
  const items = [{ path: NOTE, fields: FIELDS }, { path: PROFILE, fields: { title: "Anna Muster" } }];
  const r = (await migrateNotes(items, false, io)) as any;
  assert.equal(r.migrated, 2, JSON.stringify(r.results));
  const note = get(NOTE);
  const log = get(`${MATTER}/log.md`);
  assertNothingLost(OLD, note, log);
  assert.equal(get(archived(NOTE)), OLD);
  const parsed = parseNote(note);
  assert.deepEqual([parsed.data.type, parsed.data.entity, parsed.data.amount], ["Matter", "Anna Muster", 41.5]);
  assert.ok(parsed.body.includes(`## Status before migration (${today()})`));
  assert.ok(parsed.body.includes("## Undated history") && parsed.body.includes("## Findings") && !/^## History/m.test(parsed.body));
  assert.deepEqual(log.match(/^## .*/gm)!.filter((h) => /\d/.test(h) && !h.includes("History")), ["## 2026-03-01", "## 2026-02-10", "## 2026-02-01", "## 2026-01-15"]);
  assert.ok(log.includes("- Price letter:\n  - new price from April\n    with a long explanation\n\n  and a second paragraph."));
  assert.ok(log.includes("- 2026-02-10, 02-20 two reminders"));
  assert.equal(count(log, "Invoice received"), 2);
  assert.equal(get(PROFILE), `---\ntype: Profile\ntitle: Anna Muster\n---\n\n${PROFILE_OLD}`);

  const again = await migrateNotes(items, false, io);
  assert.equal(again.skipped, 2);
  assert.equal(get(NOTE), note);
  assert.equal(get(`${MATTER}/log.md`), log);
});

test("a retry after a crash between log.md and notes.md doesn't duplicate entries", async () => {
  put(`${MATTER}/log.md`, "# Log\n\n## 2026-04-01\n\n- Newer entry\n");
  const crashing: NotesIO = {
    ...io,
    write: (p, c) => (p === NOTE ? Promise.reject(new Error("crash")) : io.write(p, c)),
  };
  const first = await migrateNotes([{ path: NOTE, fields: FIELDS }], false, crashing);
  assert.equal(first.failed, 1);
  assert.equal(get(NOTE), OLD);
  const log = get(`${MATTER}/log.md`);
  const second = (await migrateNotes([{ path: NOTE, fields: FIELDS }], false, io)) as any;
  assert.equal(second.migrated, 1, JSON.stringify(second.results));
  assert.equal(get(`${MATTER}/log.md`), log);
  assert.equal(count(log, "Invoice received"), 2);
  assert.ok(log.includes("- Newer entry"));
  assertNothingLost(OLD, get(NOTE), log);
  // The first copy of the old log.md stays.
  assert.equal(get(archived(`${MATTER}/log.md`)), "# Log\n\n## 2026-04-01\n\n- Newer entry\n");
});

test("without a verified copy the note stays as it is", async () => {
  const broken: NotesIO = { ...io, write: (p, c) => io.write(p, p.startsWith("Archive/") ? c.slice(0, 10) : c) };
  const r = await migrateNotes([{ path: NOTE, fields: FIELDS }], false, broken);
  assert.equal(r.failed, 1);
  assert.equal(get(NOTE), OLD);
  assert.ok(!existsSync(file(`${MATTER}/log.md`)));
});

test("an earlier, different archive copy is not overwritten", async () => {
  put(archived(NOTE), "earlier");
  await migrateNotes([{ path: NOTE, fields: FIELDS }], false, io);
  assert.equal(get(archived(NOTE)), "earlier");
  assert.equal(get(archived(NOTE.replace(".md", " (2).md"))), OLD);
});

test("a failing note doesn't stop the others; closed needs no evidence", async () => {
  const other = "Entities/Anna Muster/Matters/Gym/notes.md";
  put(other, "# Gym\n\n## Status\nPaid.\n");
  const r = await migrateNotes(
    [
      { path: NOTE, fields: { ...FIELDS, "next-action": "x" } },
      { path: "Entities/Anna Muster/Matters/Nope/notes.md", fields: FIELDS },
      { path: other, fields: { title: "Gym", matter_status: "closed" } },
    ],
    false,
    io,
  );
  assert.deepEqual(r.results.map((x) => x.status), ["failed", "failed", "migrated"]);
  assert.equal(get(NOTE), OLD);
  assert.ok(!existsSync(file("Entities/Anna Muster/Matters/Gym/log.md")));
});
