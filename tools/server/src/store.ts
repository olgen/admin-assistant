// Local state of the assistant on this computer: paths, config and the action log.
// User documents and memory live in Google Drive; this is only what has to stay
// on the machine (credentials, signature, settings, log, downloaded files).

import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export const STATE_DIR = process.env.ADMIN_ASSISTANT_STATE_DIR ?? join(homedir(), ".admin-assistant");
export const GOOGLE_DIR = join(STATE_DIR, "google");
export const OAUTH_CLIENT_FILE = join(GOOGLE_DIR, "oauth-client.json");
export const TOKEN_FILE = join(GOOGLE_DIR, "token.json");
export const SIGNATURE_FILE = join(STATE_DIR, "signature", "signature.png");
export const FILES_DIR = join(STATE_DIR, "files");
export const LOG_FILE = join(STATE_DIR, "actions.log");
const CONFIG_FILE = join(STATE_DIR, "config.json");

export type Config = {
  /** Drive folder holding the assistant's notes and matters. */
  assistantFolderId?: string;
  /** Drive folder "Matters" inside the assistant folder. */
  mattersFolderId?: string;
  /** Drive folder where the scanning app puts incoming letters. */
  scanFolderId?: string;
  scanFolderName?: string;
};

export function readConfig(): Config {
  if (!existsSync(CONFIG_FILE)) return {};
  return JSON.parse(readFileSync(CONFIG_FILE, "utf8"));
}

export function updateConfig(patch: Partial<Config>): Config {
  const next = { ...readConfig(), ...patch };
  mkdirSync(STATE_DIR, { recursive: true, mode: 0o700 });
  writeFileSync(CONFIG_FILE, JSON.stringify(next, null, 2), { mode: 0o600 });
  return next;
}

export function logAction(entry: Record<string, unknown>) {
  mkdirSync(STATE_DIR, { recursive: true, mode: 0o700 });
  appendFileSync(LOG_FILE, JSON.stringify({ at: new Date().toISOString(), ...entry }) + "\n");
}
