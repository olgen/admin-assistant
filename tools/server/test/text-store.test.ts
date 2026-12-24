import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync, unlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { alone, checkIndex } from "../src/index-check.ts";
import { remember, searchTexts, storedText, sync, update, withStore, type Source, type StoreOptions } from "../src/text-store.ts";

const made: string[] = [];
after(() => made.forEach((d) => rmSync(d, { recursive: true, force: true })));

const OLD = new Date("2026-01-15T10:00:00Z");

/** A "My Drive" with invented letters, and a Google that counts what it is asked. */
function sample() {
  const myDrive = mkdtempSync(join(tmpdir(), "aa-texts-"));
  made.push(myDrive);
  const ids = new Map<string, string>(); // content → Drive ID, so that an ID survives a move
  const google = new Map<string, string>(); // Drive ID → text
  const asked: string[] = [];
  const opts: StoreOptions = {
    myDrive,
    roots: ["Admin Assistant/Entities"],
    db: join(myDrive, ".state", "text.db"),
    ids: async (_o, files) => new Map(files.flatMap((f) => (ids.has(`${f.size}`) ? [[f.path, ids.get(`${f.size}`)!] as const] : []))),
  };
  let n = 0;
  const abs = (path: string) => join(myDrive, "Admin Assistant/Entities", path);
  const put = (path: string, text: string, date = OLD) => {
    n++;
    mkdirSync(dirname(abs(path)), { recursive: true });
    writeFileSync(abs(path), "x".repeat(100 + n)); // every file has its own size and content
    utimesSync(abs(path), date, date);
    const id = `drive-id-of-document-${String(n).padStart(3, "0")}`;
    ids.set(`${100 + n}`, id);
    google.set(id, text);
    return id;
  };
  const source: Source = {
    text: async (id) => {
      asked.push(id);
      return google.get(id)!;
    },
    meta: async () => ({}),
  };
  const move = (from: string, to: string) => {
    mkdirSync(dirname(abs(to)), { recursive: true });
    renameSync(abs(from), abs(to));
  };
  const find = (q: string, under?: string) => searchTexts(opts, q, { under }).hits.map((h) => h.path.replace("Admin Assistant/Entities/", "")).sort();
  return { opts, source, asked, google, ids, put, abs, move, find };
}

const LETTER = "Stadtstrom GmbH\nIhre Vertragsnummer 1ABC 0099 887766\nWir kündigen eine Preiserhöhung an.";

test("a letter is found by a word or number inside it; moving it asks Google nothing", async () => {
  const s = sample();
  s.put("Anna Muster/Matters/Stadtstrom/2026-01-10 Stadtstrom Preis.pdf", LETTER);
  s.put("Muster Ventures/02 Finance/Vertrag.docx", "Mietvertrag über Büroräume");
  s.put("Anna Muster/Matters/Stadtstrom/notes.md", "not a document");
  const first = await update(s.opts, s.source);
  assert.deepEqual([first.documents, first.fetched, first.left], [2, 2, 0]);
  const path = "Anna Muster/Matters/Stadtstrom/2026-01-10 Stadtstrom Preis.pdf";
  assert.deepEqual(s.find("preiserhöhung"), [path]);
  assert.deepEqual(s.find("1ABC0099887766"), [path]);
  assert.deepEqual(s.find("99887766"), []); // a piece of a longer number is another number
  assert.deepEqual(s.find("Büroräume"), ["Muster Ventures/02 Finance/Vertrag.docx"]);
  assert.deepEqual(s.find("Büroräume", "Admin Assistant/Entities/Anna Muster"), []);
  assert.match(searchTexts(s.opts, "Preiserhöhung").hits[0].excerpt, /Wir kündigen eine Preiserhöhung an/);

  s.move(path, "Anna Muster/Matters/Strom/2026-01-10 Preiserhöhung.pdf");
  const second = await update(s.opts, s.source);
  assert.deepEqual([second.moved, second.fetched, second.reused, s.asked.length], [1, 0, 0, 2]);
  assert.deepEqual(s.find("1ABC0099887766"), ["Anna Muster/Matters/Strom/2026-01-10 Preiserhöhung.pdf"]);
});

test("moved without a Drive ID, or copied: the checksum finds the text", async () => {
  const s = sample();
  s.put("Anna Muster/a.pdf", LETTER);
  await update(s.opts, s.source);
  s.ids.clear();
  copyFileSync(s.abs("Anna Muster/a.pdf"), s.abs("Anna Muster/copy.pdf"));
  s.move("Anna Muster/a.pdf", "Anna Muster/b.pdf");
  const r = await update(s.opts, s.source);
  assert.deepEqual([r.reused, r.fetched, s.asked.length], [2, 0, 1]);
  assert.deepEqual(s.find("Stadtstrom"), ["Anna Muster/b.pdf", "Anna Muster/copy.pdf"]);
});

test("changed content is read again; text of deleted and excluded documents goes", async () => {
  const s = sample();
  s.put("Anna Muster/a.pdf", "erste Fassung");
  s.put("Anna Muster/Privat/arzt.pdf", "Befund");
  await update(s.opts, s.source);
  s.put("Anna Muster/a.pdf", "zweite Fassung");
  await update(s.opts, s.source);
  assert.deepEqual([s.find("erste"), s.find("zweite")], [[], ["Anna Muster/a.pdf"]]);
  s.opts.exclude = ["Admin Assistant/Entities/Anna Muster/Privat"];
  unlinkSync(s.abs("Anna Muster/a.pdf"));
  const r = await update(s.opts, s.source);
  assert.deepEqual([r.documents, r.left], [0, 0]);
  assert.equal(withStore(s.opts, (db) => db.prepare("select count(*) n from texts").get()!.n), 0);
  assert.deepEqual([s.find("zweite"), s.find("Befund")], [[], []]);
});

test("while Drive is still syncing, nothing wrong is stored", async () => {
  const s = sample();
  const now = new Date();
  s.put("Anna Muster/new.pdf", "alte Fassung in Drive", now);
  const size = statSync(s.abs("Anna Muster/new.pdf")).size;
  let meta: { size: number; modified: number } = { size: size - 1, modified: now.getTime() };
  const source: Source = { ...s.source, meta: async () => meta };
  const r = await update(s.opts, source);
  assert.deepEqual([r.pending, r.left, s.asked.length], [1, 1, 0]);
  meta = { size, modified: now.getTime() - 60_000 };
  assert.equal((await update(s.opts, source)).pending, 1); // same size, but older than here
  meta = { size, modified: now.getTime() + 60_000 }; // later is fine
  s.google.forEach((_t, id) => s.google.set(id, ""));
  assert.equal((await update(s.opts, source)).pending, 1); // no text yet for a new file: try again
  s.google.forEach((_t, id) => s.google.set(id, "neue Fassung"));
  assert.equal((await update(s.opts, source)).fetched, 1);
  assert.deepEqual(s.find("neue Fassung"), ["Anna Muster/new.pdf"]);
});

test("a photo without text is asked for once", async () => {
  const s = sample();
  s.put("Anna Muster/photo.jpg", "");
  assert.deepEqual([(await update(s.opts, s.source)).left, (await update(s.opts, s.source)).fetched, s.asked.length], [0, 0, 1]);
});

test("Google's limit stops the run and loses nothing; one bad document doesn't", async () => {
  const s = sample();
  for (let i = 0; i < 8; i++) s.put(`Anna Muster/${i}.pdf`, `Brief Nummer ${i}`);
  let calls = 0;
  const limited: Source = { ...s.source, text: async (id) => (++calls > 3 ? Promise.reject(new Error("Quota exceeded for quota metric")) : s.source.text(id)) };
  const r = await update(s.opts, limited, { atOnce: 1 });
  assert.match(r.stopped!, /limit is reached/);
  assert.deepEqual([r.fetched, r.left, r.failed.length], [3, 5, 0]);
  const broken = s.google.keys().next().value!;
  const oneBad: Source = { ...s.source, text: async (id) => (id === broken ? Promise.reject(new Error("internal error")) : s.source.text(id)) };
  const next = await update(s.opts, oneBad);
  assert.deepEqual([next.fetched + next.failed.length, next.left], [5, next.failed.length]);
  assert.equal((await update(s.opts, s.source)).left, 0);
});

test("a text read for filing is kept and used again", async () => {
  const s = sample();
  const id = s.put("Anna Muster/Matters/Krankenkasse/brief.pdf", "Beitragsbescheid");
  assert.equal(storedText(s.opts, id), undefined);
  await sync(s.opts);
  await remember(s.opts, id, "Beitragsbescheid", s.source);
  assert.deepEqual([storedText(s.opts, id), s.asked.length, s.find("Beitragsbescheid")], ["Beitragsbescheid", 0, ["Anna Muster/Matters/Krankenkasse/brief.pdf"]]);
  s.put("Anna Muster/Matters/Krankenkasse/brief.pdf", "anders"); // changed since: not the stored text any more
  assert.equal(storedText(s.opts, id), undefined);
});

test("only the user can read the store; two sessions at once get along", async () => {
  const s = sample();
  for (let i = 0; i < 12; i++) s.put(`Anna Muster/${i}.pdf`, `Brief Nummer ${i}`);
  await Promise.all([update(s.opts, s.source), update(s.opts, s.source)]);
  assert.equal(searchTexts(s.opts, "Brief Nummer").withText, 12);
  assert.equal(statSync(s.opts.db).mode & 0o777, 0o600);
});

test("Drive IDs from the files' attributes", { skip: process.platform !== "darwin" }, async () => {
  const s = sample();
  delete s.opts.ids;
  const id = s.put("Anna Muster/ü: Brief.pdf", LETTER);
  s.put("Anna Muster/not uploaded.pdf", "?");
  execFileSync("/usr/bin/xattr", ["-w", "com.google.drivefs.item-id#S", id, s.abs("Anna Muster/ü: Brief.pdf")]);
  const r = await update(s.opts, s.source);
  assert.deepEqual([r.fetched, r.pending, s.asked], [1, 1, [id]]);
});

test("the check lists what is not indexed, and why", async () => {
  const s = sample();
  s.put("Anna Muster/a.pdf", "Brief A");
  s.put("Anna Muster/b.pdf", "Brief B");
  writeFileSync(s.abs("Anna Muster/table.xlsx"), "x");
  const bad: Source = { ...s.source, text: async (id) => (id.endsWith("002") ? Promise.reject(new Error("internal error")) : s.source.text(id)) };
  assert.equal((await checkIndex(s.opts)).missing.length, 2);
  await update(s.opts, bad);
  const c = await checkIndex(s.opts);
  assert.deepEqual([c.documents, c.indexed, c.otherKinds], [2, 1, { ".xlsx": 1 }]);
  assert.deepEqual(c.missing.map((m) => [m.path, m.state, m.detail]), [["Admin Assistant/Entities/Anna Muster/b.pdf", "failed", "internal error"]]);
  await update(s.opts, s.source);
  assert.deepEqual((await checkIndex(s.opts)).missing, []);
});

test("only one background run at a time; a lock left behind doesn't block", async () => {
  const dir = mkdtempSync(join(tmpdir(), "aa-lock-"));
  made.push(dir);
  const lock = join(dir, "update.lock");
  const both = await Promise.all([alone(lock, () => new Promise((r) => setTimeout(() => r("ran"), 50))), alone(lock, async () => "ran")]);
  assert.deepEqual(both, ["ran", undefined]);
  writeFileSync(lock, "999999999");
  assert.equal(await alone(lock, async () => "ran"), "ran");
  assert.equal(existsSync(lock), false);
});

test("the hook starts the run, answers at once, and does nothing where the store isn't used", async () => {
  const s = sample();
  delete s.opts.ids;
  s.put("Anna Muster/new.pdf", "?"); // no Drive ID, so Google isn't asked
  const state = join(s.opts.myDrive, "state");
  const env = { ...process.env, ADMIN_ASSISTANT_LOCAL_DRIVE: s.opts.myDrive, ADMIN_ASSISTANT_STATE_DIR: state };
  const hook = process.env.INDEX_TEST_HOOK ?? new URL("../../../.claude/hooks/index-documents.mjs", import.meta.url).pathname;
  const fire = (event: string) => execFileSync(process.execPath, [hook], { input: JSON.stringify({ hook_event_name: event }), env, encoding: "utf8" });
  const last = join(state, "text", "last-run.json");
  const ran = async () => {
    for (let i = 0; i < 100 && !existsSync(last); i++) await new Promise((r) => setTimeout(r, 100));
    return JSON.parse(readFileSync(last, "utf8"));
  };
  assert.equal(fire("SessionEnd"), "");
  assert.equal(existsSync(state), false);

  withStore({ ...s.opts, db: join(state, "text", "text.db") }, () => {});
  const started = Date.now();
  assert.equal(fire("Stop"), "");
  assert.ok(Date.now() - started < 1400);
  const r = await ran();
  assert.deepEqual([r.documents, r.pending, r.left], [1, 1, 1]);

  rmSync(last);
  fire("Stop"); // again within two minutes: not after every answer
  await new Promise((r) => setTimeout(r, 1500));
  assert.equal(existsSync(last), false);
  fire("SessionEnd"); // but always at the end
  assert.equal((await ran()).documents, 1);
});
