import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

process.env.ADMIN_ASSISTANT_STATE_DIR = mkdtempSync(join(tmpdir(), "aa-changelog-"));
const { autoUpdateStatus, whatsNew } = await import("../src/changelog.ts");

const source = { source: "github", repo: "olgen/scaryletters" };
function config(settings: unknown, known?: unknown) {
  const dir = mkdtempSync(join(tmpdir(), "aa-config-"));
  mkdirSync(join(dir, "plugins"));
  writeFileSync(join(dir, "settings.json"), JSON.stringify(settings));
  if (known) writeFileSync(join(dir, "plugins", "known_marketplaces.json"), JSON.stringify(known));
  return dir;
}

test("a new install hears nothing about earlier versions, an update does", () => {
  assert.match(whatsNew("0.25.0").changes, /New install/);
  assert.match(whatsNew("0.26.0").changes, /^## 0\.26\.0/);
  assert.match(whatsNew("0.26.0").changes, /No changes/);
});

test("automatic updates: off after a normal install, with the entry that turns them on", () => {
  const s = autoUpdateStatus(config({ extraKnownMarketplaces: { "admin-assistant": { source } } }));
  assert.equal(s.on, false);
  assert.deepEqual(s.turnOn!.entry, { "admin-assistant": { source, autoUpdate: true } });
});

test("automatic updates: settings win over the /plugin screen's file", () => {
  const known = { "admin-assistant": { source, autoUpdate: true } };
  assert.equal(autoUpdateStatus(config({}, known)).on, true);
  assert.equal(autoUpdateStatus(config({ extraKnownMarketplaces: { "admin-assistant": { source, autoUpdate: false } } }, known)).on, false);
  assert.equal(autoUpdateStatus(config({})).installedFromMarketplace, false);
});
