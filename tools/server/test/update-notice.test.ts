import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, test } from "node:test";

const state = mkdtempSync(join(tmpdir(), "aa-notice-"));
process.env.ADMIN_ASSISTANT_STATE_DIR = state;
process.env.ADMIN_ASSISTANT_CHANGELOG = "## 1.1.0 (d)\n\n- one-one\n\n## 1.0.0 (d)\n\n- one-zero\n";
const { updateNotice } = await import("../src/update-notice.ts");
const { lastSeenVersion } = await import("../src/changelog.ts");

const HOUR = 3_600_000;
const write = (name: string, value: unknown) => writeFileSync(join(state, name), JSON.stringify(value));
const online = (latest: string, sinceHoursAgo = 0) =>
  write("update-check.json", { latest, checkedAt: new Date().toISOString(), since: new Date(Date.now() - sinceHoursAgo * HOUR).toISOString(), changelog: "## 1.2.0 (d)\n\n- one-two\n\n## 1.1.0 (d)\n\n- one-one\n" });
function config(installed: string, autoUpdate?: boolean) {
  const dir = mkdtempSync(join(tmpdir(), "aa-config-"));
  mkdirSync(join(dir, "plugins"));
  writeFileSync(join(dir, "settings.json"), JSON.stringify({ extraKnownMarketplaces: { "admin-assistant": { source: {}, autoUpdate } } }));
  writeFileSync(join(dir, "plugins", "installed_plugins.json"), JSON.stringify({ plugins: { "scaryletters@admin-assistant": [{ version: installed }] } }));
  return dir;
}

beforeEach(() => {
  rmSync(state, { recursive: true });
  mkdirSync(state);
});

test("a new install hears nothing", () => {
  online("1.1.0");
  assert.equal(updateNotice("1.1.0", config("1.1.0")), null);
  assert.equal(lastSeenVersion(), "1.1.0");
});

test("after an update: what changed, once", () => {
  write("seen-version.json", { version: "1.0.0" });
  const dir = config("1.1.0");
  const n = updateNotice("1.1.0", dir)!;
  assert.match(n, /was updated to 1\.1\.0/);
  assert.match(n, /one-one/);
  assert.doesNotMatch(n, /one-zero/);
  assert.equal(updateNotice("1.1.0", dir), null);
});

test("an update is waiting: offered with its changes, and again only after a day", () => {
  write("seen-version.json", { version: "1.1.0" });
  online("1.2.0");
  const dir = config("1.1.0");
  const n = updateNotice("1.1.0", dir)!;
  assert.match(n, /version 1\.2\.0 is available/);
  assert.match(n, /one-two/);
  assert.match(n, /Only after their yes/);
  assert.match(n, /turn on automatic updates/);
  assert.equal(updateNotice("1.1.0", dir, Date.now() + 23 * HOUR), null);
  assert.match(updateNotice("1.1.0", dir, Date.now() + 25 * HOUR)!, /is available/);
  // They heard the changes with the offer: no second telling after the update.
  assert.equal(updateNotice("1.2.0", config("1.2.0")), null);
});

test("with automatic updates on, it only speaks up when the update hasn't come for a day", () => {
  write("seen-version.json", { version: "1.1.0" });
  online("1.2.0", 1);
  assert.equal(updateNotice("1.1.0", config("1.1.0", true)), null);
  online("1.2.0", 30);
  assert.doesNotMatch(updateNotice("1.1.0", config("1.1.0", true))!, /turn on automatic updates/);
});

test("a long session: the new version is already installed, told once", () => {
  write("seen-version.json", { version: "1.1.0" });
  online("1.2.0");
  const dir = config("1.2.0", true);
  const n = updateNotice("1.1.0", dir)!;
  assert.match(n, /1\.2\.0 is already installed, but this session still runs 1\.1\.0/);
  assert.match(n, /one-two/);
  assert.equal(updateNotice("1.1.0", dir), null);
  assert.equal(updateNotice("1.2.0", dir), null);
});
