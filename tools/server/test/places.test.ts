// Where notes and documents go when the user chose another place than the main Google Drive.
// Everything runs in an invented home folder; the network is cut off.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, beforeEach, test } from "node:test";

const home = mkdtempSync(join(tmpdir(), "aa-places-"));
process.env.HOME = home;
process.env.ADMIN_ASSISTANT_STATE_DIR = join(home, ".admin-assistant");
delete process.env.ADMIN_ASSISTANT_LOCAL_DRIVE;
after(() => rmSync(home, { recursive: true, force: true }));

const places = await import("../src/places.ts");
const storage = await import("../src/storage.ts");
const drive = await import("../src/drive.ts");
const local = await import("../src/local.ts");
const mail = await import("../src/mail.ts");
const { matterUpdate } = await import("../src/matters-tools.ts");
const { liveStore } = await import("../src/text-store.ts");
const { build } = await import("../../graph/build.ts");
const { liveOptions } = await import("../../graph/live.ts");
const { withDb, gaps } = await import("../../graph/queries.ts");

const state = join(home, ".admin-assistant");
const cloud = join(home, "Library/CloudStorage");
const main = join(cloud, "GoogleDrive-anna@googlemail.com/My Drive");
const work = join(cloud, "GoogleDrive-anna@example.org/Meine Ablage");
const icloud = join(home, "Library/Mobile Documents/com~apple~CloudDocs");
const mk = (...dirs: string[]) => dirs.forEach((d) => mkdirSync(d, { recursive: true }));
const put = (file: string, text = "x") => (mk(dirname(file)), writeFileSync(file, text));

let asked: { tool: string; args: any }[] = [];
let answers: Record<string, any> = {};
globalThis.fetch = (async (_url: string, init: any) => {
  const { params } = JSON.parse(init.body);
  asked.push({ tool: params.name, args: params.arguments });
  if (!(params.name in answers)) throw new Error(`unexpected call of ${params.name}`);
  return new Response(JSON.stringify({ result: { structuredContent: answers[params.name] } }));
}) as any;

const signIn = (email: string) => put(join(state, "google/accounts", `${email}.json`), JSON.stringify({ email, access_token: "t", expiry: "2099-01-01T00:00:00Z" }));

beforeEach(() => {
  rmSync(home, { recursive: true, force: true });
  mk(main, work, join(cloud, "GoogleDrive-anna@example.org/Shared drives"), icloud, state);
  local.resetLocalDrive();
  asked = [];
  answers = {};
});

test("finds every synced cloud folder, without shared drives", () => {
  signIn("anna@gmail.com");
  mk(join(cloud, "Dropbox"), join(main, "Finance"), join(main, "Admin Assistant/Entities/Anna"));
  writeFileSync(join(home, ".claude.json"), JSON.stringify({ oauthAccount: { organizationType: "claude_team" } }));
  const o = storage.storageOptions();
  assert.equal(o.claudePlan, "team");
  assert.deepEqual(o.places.map((p) => p.root).sort(), [main, work, icloud, join(cloud, "Dropbox")].sort());
  const g = o.places.find((p) => p.root === main)!;
  assert.deepEqual([g.hasKnowledge, g.topFolders, g.documentSearch], [true, ["Finance"], true]);
  assert.equal(o.places.find((p) => p.root === work)!.documentSearch, false);
  assert.equal(places.claudePlan(), "team");
});

test("without a choice, only the main account's Drive counts", () => {
  mk(join(main, "Admin Assistant"), join(work, "Admin Assistant"));
  assert.equal(local.localDrive(), null);
  signIn("anna@gmail.com");
  assert.equal(local.localDrive()?.assistant, join(main, "Admin Assistant"));
});

test("iCloud needs no Google sign-in, and nothing ever falls back to Drive", async () => {
  storage.storageSetup({ knowledgeIn: icloud, documents: "canonical" });
  await drive.notesWrite("Entities/Anna/profile.md", "hi");
  assert.equal(readFileSync(join(icloud, "Admin Assistant/Entities/Anna/profile.md"), "utf8"), "hi");
  await assert.rejects(drive.notesRead("nope.md"), /^Error: No note at nope\.md/);
  await assert.rejects(drive.notesList("Entities/Nobody"), /Folder not found/);
  assert.equal(liveStore(), null);

  signIn("anna@gmail.com"); // a main account now exists, but the notes are elsewhere
  renameSync(join(icloud, "Admin Assistant"), join(icloud, "gone"));
  put(join(home, "a.pdf"));
  await assert.rejects(drive.notesWrite("a.md", "x"), /can't be found on this Mac/);
  await assert.rejects(drive.uploadFile(join(home, "a.pdf"), "Entities/Anna"), /can't be found on this Mac/);
  assert.equal(existsSync(join(icloud, "Admin Assistant")), false);
  assert.match(storage.storageStatus().problem ?? "", /can't be found/);
  assert.deepEqual(asked, []);
});

test("existing notes are not left behind unnoticed", () => {
  signIn("anna@gmail.com");
  put(join(main, "Admin Assistant/entities.md"));
  assert.throws(() => storage.storageSetup({ knowledgeIn: icloud }), /already has notes in .*nothing was changed/);
  assert.equal(places.readPlaces().knowledge, undefined);
  assert.equal(existsSync(join(icloud, "Admin Assistant")), false);
  put(join(icloud, "Admin Assistant/entities.md")); // copied there
  const r = storage.storageSetup({ knowledgeIn: join(icloud, "Admin Assistant") });
  assert.equal(r.folderOnThisMac, join(icloud, "Admin Assistant"));
  assert.match(r.next!.join(" "), /old folder/);
});

test("notes known only to Drive online count as existing; choosing that Drive itself is fine", () => {
  signIn("anna@gmail.com");
  put(join(state, "config.json"), JSON.stringify({ email: "anna@gmail.com", assistantFolderId: "abc" }));
  assert.throws(() => storage.storageSetup({ knowledgeIn: icloud }), /already has notes/);
  const r = storage.storageSetup({ knowledgeIn: main });
  assert.match(r.next![0], /assistant_setup/);
  assert.equal(places.onlyOnDisk(), undefined);
  assert.equal(existsSync(join(main, "Admin Assistant")), false); // Drive makes it, or there would be two
});

test("bad choices change nothing", () => {
  assert.throws(() => storage.storageSetup({}), /Nothing to set/);
  assert.throws(() => storage.storageSetup({ knowledgeIn: "Docs" }), /full path/);
  assert.throws(() => storage.storageSetup({ knowledgeIn: icloud, documents: "own" }), /documentsFolder/);
  assert.throws(() => storage.storageSetup({ knowledgeIn: icloud, documents: "own", documentsFolder: join(home, "no") }), /There is no folder/);
  assert.deepEqual(places.readPlaces(), {});
  mk(join(home, "Stuff"));
  assert.match(storage.storageSetup({ knowledgeIn: join(home, "Stuff") }).warnings![0], /this Mac only/);
});

test("a scan is copied to iCloud and its original put aside", async () => {
  signIn("anna@gmail.com");
  put(join(state, "config.json"), JSON.stringify({ email: "anna@gmail.com", scanFolderId: "scans", scanFolderName: "Document Scans" }));
  storage.storageSetup({ knowledgeIn: icloud });
  answers = {
    get_file_metadata: { id: "f1", title: "Scan.pdf", mimeType: "application/pdf", parentId: "scans" },
    download_file_content: { content: Buffer.from("letter").toString("base64"), title: "Scan.pdf", mimeType: "application/pdf" },
    search_files: { files: [{ id: "filed", title: "Filed", mimeType: "application/vnd.google-apps.folder" }] },
    update_file: {},
  };
  const r = await drive.fileDriveItems([{ fileId: "f1", newTitle: "2026-12-12 AOK.pdf", folderPath: "Entities/Anna/Matters/AOK" }]);
  assert.deepEqual([r.filed, r.failed], [1, 0]);
  assert.match(r.results[0].original, /Filed/);
  assert.equal(readFileSync(join(icloud, "Admin Assistant/Entities/Anna/Matters/AOK/2026-12-12 AOK.pdf"), "utf8"), "letter");
  assert.deepEqual(asked.find((a) => a.tool === "update_file")!.args, { fileId: "f1", title: "2026-12-12 AOK.pdf", parentId: "filed" });
  // The same name again: nothing is overwritten and the original stays.
  asked = [];
  assert.equal((await drive.fileDriveItems([{ fileId: "f1", newTitle: "2026-12-12 AOK.pdf", folderPath: "Entities/Anna/Matters/AOK" }])).failed, 1);
  assert.equal(asked.some((a) => a.tool === "update_file"), false);
  // Aside but failing: filed all the same, and said so.
  delete answers.update_file;
  const again = await drive.fileDriveItems([{ fileId: "f1", newTitle: "Other.pdf", folderPath: "Entities/Anna/Matters/AOK" }]);
  assert.match(again.results[0].original, /could not be moved.*Don't file it again/);
});

test("the user's own structure: documents go there, notes stay together and link to them", async () => {
  signIn("anna@gmail.com");
  mk(join(main, "Admin Assistant/Entities/Anna/Matters"), join(main, "Ablage/Versicherung"));
  storage.storageSetup({ knowledgeIn: main, documents: "own", documentsFolder: join(main, "Ablage") });
  put(join(home, "bill.pdf"));
  const up = await drive.uploadFile(join(home, "bill.pdf"), "Documents/Versicherung", "2026 AOK (neu).pdf");
  assert.equal(up.path, join(main, "Ablage/Versicherung/2026 AOK (neu).pdf"));
  await assert.rejects(drive.uploadFile(join(home, "bill.pdf"), "Documents/../../x"), /Invalid path/);

  const P = "Entities/Anna/Matters/AOK";
  const r: any = await matterUpdate({ path: P, fields: { title: "AOK", matter_status: "info" }, log: "Letter came", documents: [{ file: "Documents/Versicherung/2026 AOK (neu).pdf", quotes: ["Beitrag 100"] }] });
  assert.match(JSON.stringify(r), /Compare them/);
  const log = readFileSync(join(main, "Admin Assistant", P, "log.md"), "utf8");
  assert.match(log, /\]\(\.\.\/\.\.\/\.\.\/\.\.\/\.\.\/Ablage\/Versicherung\/2026%20AOK%20%28neu%29\.pdf\)/);
  await assert.rejects(matterUpdate({ path: P, log: "x", documents: [{ file: "Documents/none.pdf" }] }), /There is no file/);
  build(liveOptions());
  assert.equal(withDb(liveOptions().db, (db: any) => gaps(db).problems.filter((p: any) => p.kind === "broken reference").length), 0);

  // A scan on disk in the same Drive is moved, not copied.
  put(join(main, "Document Scans/Scan.pdf"));
  local.rememberLocation([{ id: "s1", rel: "Document Scans/Scan.pdf" }]);
  const f = await drive.fileDriveItems([{ fileId: "s1", newTitle: "Neu.pdf", folderPath: "Documents/Versicherung" }]);
  assert.equal(f.results[0].source, "local");
  assert.equal(existsSync(join(main, "Ablage/Versicherung/Neu.pdf")), true);
  assert.equal(existsSync(join(main, "Document Scans/Scan.pdf")), false);
  assert.deepEqual(asked, []);

  rmSync(join(main, "Ablage"), { recursive: true });
  await assert.rejects(drive.uploadFile(join(home, "bill.pdf"), "Documents/Versicherung"), /can't be found on this Mac/);
});

test("documents in another cloud than the notes get a full link", async () => {
  storage.storageSetup({ knowledgeIn: icloud, documents: "own", documentsFolder: work });
  put(join(work, "A b.pdf"));
  mk(join(icloud, "Admin Assistant/Entities/Anna"));
  await matterUpdate({ path: "Entities/Anna/Matters/X", fields: { title: "X", matter_status: "info" }, log: "Came", documents: [{ file: "Documents/A b.pdf" }] });
  assert.match(readFileSync(join(icloud, "Admin Assistant/Entities/Anna/Matters/X/log.md"), "utf8"), /\]\(file:\/\/\/.*A%20b\.pdf\)/);
});

test("one route per mailbox", async () => {
  signIn("anna@gmail.com");
  signIn("anna@example.org");
  places.setMailVia("Anna@Example.org", "claude_connector");
  answers = { search_threads: { threads: [] } };
  const r = await mail.mailSearch("x");
  assert.deepEqual(r.perAccount.map((a) => a.account), ["anna@gmail.com"]);
  assert.deepEqual(r.alsoSearch?.accounts, ["anna@example.org"]);
  assert.equal((await mail.mailSearch("x", 5, undefined, "anna@example.org")).perAccount.length, 1);
  places.setMailVia("anna@example.org", "assistant");
  assert.equal((await mail.mailSearch("x")).perAccount.length, 2);
  rmSync(join(state, "google"), { recursive: true });
  await assert.rejects(mail.mailSearch("x"), /isn't connected/);
  places.setMailVia("anna@example.org", "claude_connector");
  assert.deepEqual((await mail.mailSearch("x")).alsoSearch?.accounts, ["anna@example.org"]);
});

test("the reminder hook looks where the notes are", () => {
  storage.storageSetup({ knowledgeIn: icloud });
  put(join(icloud, "Admin Assistant/Entities/Anna/Matters/AOK/a.pdf"));
  const run = (input: unknown) =>
    execFileSync(process.execPath, [join(import.meta.dirname, "../../../.claude/hooks/record-filed.mjs")], { input: JSON.stringify(input), encoding: "utf8", env: { HOME: home, ADMIN_ASSISTANT_STATE_DIR: state } });
  run({ session_id: "s", hook_event_name: "PostToolUse", tool_name: "mcp__scaryletters__drive_upload", tool_response: { folder: "Entities/Anna/Matters/AOK", title: "a.pdf" } });
  assert.match(run({ session_id: "s", hook_event_name: "Stop" }), /a\.pdf/);
});
