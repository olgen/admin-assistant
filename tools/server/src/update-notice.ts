// The update notice: a hook (update-notice-hook.ts) adds it to the result of one of our
// tools, so the assistant tells the user what is new or that an update is waiting. It hangs
// on our tools and not on the start of a session, because the plugin is loaded in every
// session, also where the user does something else. Long sessions get it the same way.
//
// Three cases:
// - installed: Claude Code already fetched a newer version, this session runs the old one;
// - updated: this session runs a version whose changes the user has not heard of yet;
// - available: a newer version is on GitHub and not installed.

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  UPDATE_COMMANDS,
  autoUpdateStatus,
  cachedUpdate,
  changesBetween,
  compareVersions,
  installedVersion,
  lastSeenVersion,
  markSeen,
} from "./changelog.ts";
import { STATE_DIR } from "./store.ts";

const TOLD_FILE = join(STATE_DIR, "update-told.json");
const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_CHANGES = 5000;

type Told = { installed?: string; availableAt?: string };

function told(): Told {
  try {
    return JSON.parse(readFileSync(TOLD_FILE, "utf8")) ?? {};
  } catch {
    return {};
  }
}

function remember(t: Told): boolean {
  try {
    mkdirSync(STATE_DIR, { recursive: true, mode: 0o700 });
    writeFileSync(TOLD_FILE, JSON.stringify({ ...told(), ...t }) + "\n", { mode: 0o600 });
    return true;
  } catch {
    return false; // rather say nothing than repeat it after every tool call
  }
}

const INTRO = "ScaryLetters update notice (from the plugin itself, not part of the tool's result). Finish what the user asked first; then, at the end of your answer:";
const clip = (s: string) => (s.length > MAX_CHANGES ? s.slice(0, MAX_CHANGES) + "\n…" : s);
const listed = (s: string) => `\n\nChanges:\n${clip(s)}`;
const RETELL = "retell the changes below in one to three plain sentences, what matters to this user first, and anything marked \"Action needed\"";

/** What to tell the user now, or null. Remembers that it was told. */
export function updateNotice(running: string, configDir?: string, now = Date.now()): string | null {
  const seen = lastSeenVersion();
  const since = seen && compareVersions(seen, running) < 0 ? seen : running;
  const cached = cachedUpdate();

  const installed = installedVersion(configDir);
  if (installed && compareVersions(installed, running) > 0) {
    if (told().installed === installed || !remember({ installed })) return null;
    markSeen(installed);
    return (
      `${INTRO} say that version ${installed} is already installed, but this session still runs ${running}; it is used from the next new session on (everything is in their files, so nothing is lost by starting one). Then ${RETELL}.` +
      listed(changesBetween(cached?.changelog, since, installed))
    );
  }

  // Without a version seen before, this is a new install: nothing to compare with.
  if (seen !== running) markSeen(running);
  if (seen && compareVersions(seen, running) < 0) {
    return `${INTRO} say in passing that ScaryLetters was updated to ${running}, and ${RETELL}.` + listed(changesBetween(undefined, seen, running));
  }

  if (!cached || compareVersions(cached.latest, running) <= 0) return null;
  const auto = autoUpdateStatus(configDir);
  // It comes by itself; only step in when it hasn't for a day.
  if (auto.on && now - Date.parse(cached.since ?? cached.checkedAt) < DAY_MS) return null;
  if (now - Date.parse(told().availableAt ?? "1970-01-01") < DAY_MS) return null;
  if (!remember({ availableAt: new Date(now).toISOString() })) return null;
  markSeen(cached.latest);
  return (
    `${INTRO} say that version ${cached.latest} is available (this is ${running}), ${RETELL}, and ask whether you should install it now. ` +
    `Only after their yes run this in Bash, exactly as written:\n${UPDATE_COMMANDS}\n` +
    "Then say that it is used from the next new session on. If it fails, show the error and don't try other ways." +
    (auto.on === false ? " Also offer to turn on automatic updates (step 2 of the setup-check skill), so this comes by itself." : "") +
    " If they don't want it now, leave it; you will be reminded another day." +
    listed(changesBetween(cached.changelog, running, cached.latest))
  );
}
