// What's new: the plugin's CHANGELOG.md, and the version the user was last told about.
//
// The plugin build puts CHANGELOG.md into the bundle (ADMIN_ASSISTANT_CHANGELOG);
// run from source, it is read from the repository root. The last version the
// user has seen is kept on this computer, so the setup check can say what is new
// since then.

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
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

const VERSION_RE = /^\d+\.\d+\.\d+$/;

/** Compare "1.2.3" versions: negative if a < b. */
export function compareVersions(a: string, b: string): number {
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
    .filter((s) => VERSION_RE.test(s.version));
}

export function lastSeenVersion(): string | null {
  try {
    const v = JSON.parse(readFileSync(SEEN_FILE, "utf8")).version;
    return VERSION_RE.test(v) ? v : null;
  } catch {
    return null;
  }
}

/** Remember that the user was told about the changes up to `version`. Never goes back. */
export function markSeen(version: string) {
  const before = lastSeenVersion();
  if (before && compareVersions(before, version) >= 0) return;
  try {
    mkdirSync(STATE_DIR, { recursive: true, mode: 0o700 });
    writeFileSync(SEEN_FILE, JSON.stringify({ version }) + "\n", { mode: 0o600 });
  } catch {
    // Not remembered; the user hears about the same changes again.
  }
}

/**
 * What changed since the version the user last saw (nothing on a new install: there
 * is no old version to compare with), and remember the current version as seen.
 */
export function whatsNew(current: string) {
  const lastSeen = lastSeenVersion();
  const all = sections().filter((s) => compareVersions(s.version, current) <= 0);
  const fresh = lastSeen ? all.filter((s) => compareVersions(s.version, lastSeen!) > 0) : [];
  markSeen(current);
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

/** The version Claude Code has on disk for this plugin; a running session may still use an older one. */
export function installedVersion(configDir = process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), ".claude")): string | null {
  try {
    const file = JSON.parse(readFileSync(join(configDir, "plugins", "installed_plugins.json"), "utf8"));
    const versions = (file.plugins?.[`scaryletters@${MARKETPLACE}`] ?? []).map((p: any) => p.version).filter((v: unknown) => VERSION_RE.test(String(v)));
    return versions.sort(compareVersions).at(-1) ?? null;
  } catch {
    return null;
  }
}

/**
 * For the assistant's Bash tool: Claude Code names its own program there, so this also
 * works on a Mac with only the desktop app, where there is no `claude` command.
 */
export const UPDATE_COMMANDS =
  `"\${CLAUDE_CODE_EXECPATH:-claude}" plugin marketplace update ${MARKETPLACE} && ` + `"\${CLAUDE_CODE_EXECPATH:-claude}" plugin update scaryletters@${MARKETPLACE}`;

const UPDATE_FILE = join(STATE_DIR, "update-check.json");
const LATEST_URL = "https://raw.githubusercontent.com/olgen/scaryletters/main/package.json";
const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;

/** What GitHub said last: the newest version, since when we know it, and the newest changelog sections. */
type UpdateCheck = { latest: string; checkedAt: string; since?: string; changelog?: string };

export function cachedUpdate(): (UpdateCheck & { stale: boolean }) | null {
  try {
    const c = JSON.parse(readFileSync(UPDATE_FILE, "utf8"));
    if (!VERSION_RE.test(c.latest)) return null;
    return { ...c, stale: !(Date.now() - Date.parse(c.checkedAt) < CHECK_EVERY_MS) };
  } catch {
    return null;
  }
}

/** Ask GitHub for the newest version and its changelog and remember both; null when offline. */
export async function checkForUpdate(): Promise<UpdateCheck | null> {
  try {
    const get = async (url: string) => {
      const res = await fetch(url, { signal: AbortSignal.timeout(4000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.text();
    };
    const latest = JSON.parse(await get(LATEST_URL)).version;
    if (!VERSION_RE.test(latest)) return null;
    const before = cachedUpdate();
    const now = new Date().toISOString();
    const known = before?.latest === latest ? before : null;
    const changelog =
      known?.changelog ??
      (await get(LATEST_URL.replace("package.json", "CHANGELOG.md")).then(
        (t) => sections(t).slice(0, 15).map((s) => s.text).join("\n\n"),
        () => undefined,
      ));
    const found: UpdateCheck = { latest, checkedAt: now, since: known?.since ?? now, changelog };
    try {
      mkdirSync(STATE_DIR, { recursive: true, mode: 0o700 });
      writeFileSync(UPDATE_FILE, JSON.stringify(found) + "\n", { mode: 0o600 });
    } catch {
      // Not remembered; the next call asks again.
    }
    return found;
  } catch {
    return null; // offline: say nothing
  }
}

/**
 * Whether a newer version is on GitHub (only the public package.json is fetched,
 * nothing about the user is sent), with the commands to update in Claude Code.
 */
export async function updateStatus(current: string) {
  const cached = cachedUpdate();
  const found = cached && !cached.stale ? cached : await checkForUpdate();
  if (!found) return { checked: false, available: false, current };
  const latest = found.latest;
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
    commandsForBash: UPDATE_COMMANDS,
    note: "The user runs commandsClaudeCode in a terminal, or the assistant runs commandsForBash with the user's yes (they also work where only the Claude app is installed). The update only takes effect in a NEW session: start a new session or restart Claude Code afterwards. In Cowork, use the marketplace's update button instead (hard to find; if it doesn't help, remove and re-add the marketplace).",
    changesSinceCurrent: changesBetween(found.changelog, current, latest),
  };
}

/** Changelog lines of the versions after `after`, up to `upTo`. */
export function changesBetween(source: string | undefined, after: string, upTo: string): string {
  return (
    sections(source)
      .filter((s) => compareVersions(s.version, after) > 0 && compareVersions(s.version, upTo) <= 0)
      .map((s) => s.text)
      .join("\n\n") || "See the changelog: https://github.com/olgen/scaryletters/blob/main/CHANGELOG.md"
  );
}
