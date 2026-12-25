// What's new: the plugin's CHANGELOG.md, and the version the user was last told about.
//
// The plugin build puts CHANGELOG.md into the bundle (ADMIN_ASSISTANT_CHANGELOG);
// run from source, it is read from the repository root. The last version the
// user has seen is kept on this computer, so the setup check can say what is new
// since then.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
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
function sections(source: string = changelogText()): { version: string; text: string }[] {
  return source
    .split(/^## /m)
    .slice(1)
    .map((s) => ({ version: s.split(/[\s(]/, 1)[0], text: "## " + s.trim() }))
    .filter((s) => /^\d+\.\d+\.\d+$/.test(s.version));
}

/**
 * What changed since the version the user last saw (nothing on a new install: there
 * is no old version to compare with), and remember the current version as seen.
 */
export function whatsNew(current: string) {
  let lastSeen: string | null = null;
  try {
    if (existsSync(SEEN_FILE)) lastSeen = JSON.parse(readFileSync(SEEN_FILE, "utf8")).version ?? null;
  } catch {
    lastSeen = null;
  }
  const all = sections().filter((s) => compareVersions(s.version, current) <= 0);
  const fresh = lastSeen ? all.filter((s) => compareVersions(s.version, lastSeen!) > 0) : [];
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
    changes: !lastSeen
      ? "New install: nothing to report, don't mention changes."
      : fresh.map((s) => s.text).join("\n\n") || "No changes since the version the user last saw.",
    changelog: "https://github.com/olgen/scaryletters/blob/main/CHANGELOG.md",
  };
}

const MARKETPLACE = "admin-assistant";

/**
 * Whether Claude Code installs new versions by itself. It is off for marketplaces like
 * ours until the user turns it on, and a marketplace can't turn it on for them. The
 * entry in settings.json wins over the one the /plugin screen writes.
 */
export function autoUpdateStatus(configDir = process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), ".claude")) {
  const settingsFile = join(configDir, "settings.json");
  const entry = (file: string, pick: (json: any) => any) => {
    try {
      return pick(JSON.parse(readFileSync(file, "utf8")));
    } catch {
      return undefined;
    }
  };
  const declared = entry(settingsFile, (j) => j.extraKnownMarketplaces?.[MARKETPLACE]);
  const known = entry(join(configDir, "plugins", "known_marketplaces.json"), (j) => j[MARKETPLACE]);
  if (!declared && !known) return { installedFromMarketplace: false, on: null };
  const on = (declared?.autoUpdate ?? known?.autoUpdate) === true;
  return {
    installedFromMarketplace: true,
    on,
    ...(on
      ? {}
      : {
          turnOn: {
            file: settingsFile,
            // Merge into extraKnownMarketplaces, keep everything else in the file.
            entry: { [MARKETPLACE]: { source: declared?.source ?? known?.source, autoUpdate: true } },
          },
        }),
  };
}

const UPDATE_FILE = join(STATE_DIR, "update-check.json");
const LATEST_URL = "https://raw.githubusercontent.com/olgen/scaryletters/main/package.json";
const DAY_MS = 24 * 60 * 60 * 1000;

/** The newest version on GitHub (cached for a day); null when offline or unreadable. */
async function latestVersion(): Promise<string | null> {
  try {
    if (existsSync(UPDATE_FILE)) {
      const c = JSON.parse(readFileSync(UPDATE_FILE, "utf8"));
      if (typeof c.latest === "string" && Date.now() - Date.parse(c.checkedAt) < DAY_MS) return c.latest;
    }
  } catch {
    // Unreadable cache: ask again.
  }
  try {
    const res = await fetch(LATEST_URL, { signal: AbortSignal.timeout(4000) });
    if (!res.ok) return null;
    const latest = (await res.json()).version;
    if (typeof latest !== "string" || !/^\d+\.\d+\.\d+$/.test(latest)) return null;
    try {
      mkdirSync(STATE_DIR, { recursive: true, mode: 0o700 });
      writeFileSync(UPDATE_FILE, JSON.stringify({ latest, checkedAt: new Date().toISOString() }) + "\n", { mode: 0o600 });
    } catch {
      // Not cached; the next call asks again.
    }
    return latest;
  } catch {
    return null; // offline: say nothing
  }
}

/**
 * Whether a newer version is on GitHub (only the public package.json is fetched,
 * nothing about the user is sent), with the commands to update in Claude Code.
 */
export async function updateStatus(current: string) {
  const latest = await latestVersion();
  if (!latest) return { checked: false, available: false, current };
  if (compareVersions(latest, current) <= 0) return { checked: true, available: false, current, latest };
  return {
    checked: true,
    available: true,
    current,
    latest,
    commandsClaudeCode: [
      "claude plugin marketplace update admin-assistant",
      "claude plugin update scaryletters@admin-assistant",
    ],
    note: "Run both commands in a terminal (or let the assistant run them, with the user's yes). The update only takes effect in a NEW session: start a new session or restart Claude Code afterwards. In Cowork, use the marketplace's update button instead (hard to find; if it doesn't help, remove and re-add the marketplace).",
    changesSinceCurrent: await changesAfter(current, latest),
  };
}

/** Changelog lines of the versions after `current`, from the public changelog on GitHub. */
async function changesAfter(current: string, latest: string): Promise<string> {
  const fallback = "See the changelog: https://github.com/olgen/scaryletters/blob/main/CHANGELOG.md";
  try {
    const res = await fetch(LATEST_URL.replace("package.json", "CHANGELOG.md"), { signal: AbortSignal.timeout(4000) });
    if (!res.ok) return fallback;
    return (
      sections(await res.text())
        .filter((s) => compareVersions(s.version, current) > 0 && compareVersions(s.version, latest) <= 0)
        .map((s) => s.text)
        .join("\n\n") || fallback
    );
  } catch {
    return fallback;
  }
}
