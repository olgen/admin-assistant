// What's new: the plugin's CHANGELOG.md, and the version the user was last told about.
//
// The plugin build puts CHANGELOG.md into the bundle (ADMIN_ASSISTANT_CHANGELOG);
// run from source, it is read from the repository root. The last version the
// user has seen is kept on this computer, so the setup check can say what is new
// since then.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { STATE_DIR } from "./store.ts";

const SEEN_FILE = join(STATE_DIR, "seen-version.json");

function changelogText(): string {
  if (process.env.ADMIN_ASSISTANT_CHANGELOG) return process.env.ADMIN_ASSISTANT_CHANGELOG;
  try {
    return readFileSync(new URL("../../../CHANGELOG.md", import.meta.url), "utf8");
  } catch {
    return "";
  }
}

/** Compare "1.2.3" versions: negative if a < b. */
function compareVersions(a: string, b: string): number {
  const pa = a.split(".").map(Number);
  const pb = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) - (pb[i] ?? 0);
  return 0;
}

/** The changelog's version sections ("## 0.9.2 (date)"), newest first; "Unreleased" is left out. */
function sections(): { version: string; text: string }[] {
  return changelogText()
    .split(/^## /m)
    .slice(1)
    .map((s) => ({ version: s.split(/[\s(]/, 1)[0], text: "## " + s.trim() }))
    .filter((s) => /^\d+\.\d+\.\d+$/.test(s.version));
}

/**
 * What changed since the version the user last saw (only the current version's
 * section the first time), and remember the current version as seen.
 */
export function whatsNew(current: string) {
  let lastSeen: string | null = null;
  try {
    if (existsSync(SEEN_FILE)) lastSeen = JSON.parse(readFileSync(SEEN_FILE, "utf8")).version ?? null;
  } catch {
    lastSeen = null;
  }
  const all = sections().filter((s) => compareVersions(s.version, current) <= 0);
  const fresh = lastSeen ? all.filter((s) => compareVersions(s.version, lastSeen!) > 0) : all.slice(0, 1);
  if (lastSeen !== current) {
    try {
      mkdirSync(STATE_DIR, { recursive: true, mode: 0o700 });
      writeFileSync(SEEN_FILE, JSON.stringify({ version: current }) + "\n", { mode: 0o600 });
    } catch {
      // Not remembered; the next check shows the same changes again.
    }
  }
  return {
    lastSeenVersion: lastSeen,
    changes: fresh.map((s) => s.text).join("\n\n") || "No changes since the version the user last saw.",
    changelog: "https://github.com/olgen/admin-assistant/blob/main/CHANGELOG.md",
  };
}
