// Local state of the assistant on this computer: paths, config and the action log.
// User documents and memory live in Google Drive; this is only what has to stay
// on the machine (credentials, signature, settings, log, downloaded files).

import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, copyFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export const STATE_DIR = process.env.ADMIN_ASSISTANT_STATE_DIR ?? join(homedir(), ".admin-assistant");
export const GOOGLE_DIR = join(STATE_DIR, "google");
export const OAUTH_CLIENT_FILE = join(GOOGLE_DIR, "oauth-client.json");
/** The single sign-in file of earlier versions; copied into accounts/ on first use. */
export const TOKEN_FILE = join(GOOGLE_DIR, "token.json");
export const SIGNATURE_FILE = join(STATE_DIR, "signature", "signature.png");
export const FILES_DIR = join(STATE_DIR, "files");
export const LOG_FILE = join(STATE_DIR, "actions.log");
const CONFIG_FILE = join(STATE_DIR, "config.json");

export type Config = {
  /** Google account these settings belong to; ignored for another account. */
  email?: string;
  /** Drive folder holding the assistant's entities, matters and notes. */
  assistantFolderId?: string;
  /** Drive folder "Entities" inside the assistant folder. */
  entitiesFolderId?: string;
  /** Drive folder where the scanning app puts incoming letters. */
  scanFolderId?: string;
  scanFolderName?: string;
  /** Folders inside the assistant folder whose documents are not kept in the text store. */
  textStoreExclude?: string[];
};

// ---------------------------------------------------------------- Google accounts
//
// One sign-in per Google account: google/accounts/<address>.json. One of them is
// the main account (google/accounts.json): Drive, notes and settings belong to it,
// and new mail goes out from it unless another account is named. Mail tools can
// use every account. (Before, there was a single google/token.json; it is copied
// into accounts/ on first use and then no longer read.)

export const ACCOUNTS_DIR = join(GOOGLE_DIR, "accounts");
const ACCOUNTS_FILE = join(GOOGLE_DIR, "accounts.json");

/** Compare Google addresses; @gmail.com and @googlemail.com are the same account. */
export function sameAccount(a: string, b: string): boolean {
  const norm = (e: string) => e.trim().toLowerCase().replace(/@googlemail\.com$/, "@gmail.com");
  return norm(a) === norm(b);
}

/** The file holding one account's sign-in. */
export function accountFile(email: string): string {
  const safe = email.trim().toLowerCase().replace(/[^a-z0-9@._+-]/g, "_");
  return join(ACCOUNTS_DIR, `${safe}.json`);
}

function migrateLegacyToken() {
  if (!existsSync(TOKEN_FILE)) return;
  try {
    const email = JSON.parse(readFileSync(TOKEN_FILE, "utf8")).email;
    if (!email) return;
    mkdirSync(ACCOUNTS_DIR, { recursive: true, mode: 0o700 });
    // Copy, not move: servers of an older version may still be running and read token.json.
    if (!existsSync(accountFile(email))) copyFileSync(TOKEN_FILE, accountFile(email));
    if (!existsSync(ACCOUNTS_FILE)) writeFileSync(ACCOUNTS_FILE, JSON.stringify({ main: email }, null, 2), { mode: 0o600 });
  } catch {
    // Another server process may be migrating at the same time; it will finish.
  }
}

/** Addresses of all signed-in Google accounts, main account first. */
export function listAccounts(): string[] {
  migrateLegacyToken();
  if (!existsSync(ACCOUNTS_DIR)) return [];
  const emails: string[] = [];
  for (const f of readdirSync(ACCOUNTS_DIR).filter((n) => n.endsWith(".json"))) {
    try {
      const email = JSON.parse(readFileSync(join(ACCOUNTS_DIR, f), "utf8")).email;
      if (email) emails.push(email);
    } catch {}
  }
  const main = storedMain();
  return emails.sort((a, b) => Number(!!main && sameAccount(b, main)) - Number(!!main && sameAccount(a, main)) || a.localeCompare(b));
}

function storedMain(): string | undefined {
  if (!existsSync(ACCOUNTS_FILE)) return undefined;
  try {
    return JSON.parse(readFileSync(ACCOUNTS_FILE, "utf8")).main;
  } catch {
    return undefined;
  }
}

/** The main account: Drive, notes and settings belong to it. */
export function mainAccount(): string | undefined {
  const all = listAccounts();
  const main = storedMain();
  return all.find((e) => main && sameAccount(e, main)) ?? all[0];
}

export function setMainAccount(email: string) {
  mkdirSync(GOOGLE_DIR, { recursive: true, mode: 0o700 });
  writeFileSync(ACCOUNTS_FILE, JSON.stringify({ main: email }, null, 2), { mode: 0o600 });
}

/** The signed-in account for `account` (an address, or undefined for the main account). */
export function resolveAccount(account?: string): string {
  const all = listAccounts();
  if (!all.length) throw new Error("Google isn't connected yet. Sign in with the google_sign_in tool (the setup-check skill walks through it).");
  if (!account) return mainAccount()!;
  const hit = all.find((e) => sameAccount(e, account));
  if (!hit) throw new Error(`No signed-in Google account ${account}. Signed in: ${all.join(", ")}. Add one with google_sign_in.`);
  return hit;
}

/** The main account's address, or undefined. Settings and the local Drive folder belong to it. */
export function signedInEmail(): string | undefined {
  return mainAccount();
}

/** Settings of the signed-in account. Settings saved for another account count as not set up. */
export function readConfig(): Config {
  if (!existsSync(CONFIG_FILE)) return {};
  const config: Config = JSON.parse(readFileSync(CONFIG_FILE, "utf8"));
  const email = signedInEmail();
  if (config.email && email && !sameAccount(config.email, email)) return {};
  return config;
}

export function updateConfig(patch: Partial<Config>): Config {
  const next = { ...readConfig(), ...patch, email: signedInEmail() };
  mkdirSync(STATE_DIR, { recursive: true, mode: 0o700 });
  writeFileSync(CONFIG_FILE, JSON.stringify(next, null, 2), { mode: 0o600 });
  return next;
}

export function logAction(entry: Record<string, unknown>) {
  mkdirSync(STATE_DIR, { recursive: true, mode: 0o700 });
  appendFileSync(LOG_FILE, JSON.stringify({ at: new Date().toISOString(), ...entry }) + "\n");
}
