// Where things live, as the user chose it: the place of the assistant's knowledge
// (the "Admin Assistant" folder with all notes), whose folder structure documents follow,
// and which mail accounts are read through Claude's own Gmail connector.
//
// Kept in ~/.admin-assistant/places.json, apart from config.json: these choices don't
// belong to a Google account (the knowledge can be in iCloud, without any).
// Without a choice everything is as it always was: "My Drive" of the main Google account.

import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, resolve, sep } from "node:path";
import { STATE_DIR, sameAccount, signedInEmail } from "./store.ts";

export const ASSISTANT = "Admin Assistant";
/** Paths of tools that start with this are in the user's own folder structure, if they use one. */
export const DOCUMENTS = "Documents";
const PLACES_FILE = join(STATE_DIR, "places.json");

/** local: not known to be synced to a cloud. */
export type Service = "google_drive" | "icloud" | "other_cloud" | "local";
export type Knowledge = { /** The folder that holds "Admin Assistant". */ root: string; service: Service; account?: string };
export type Documents = { structure: "canonical" } | { structure: "own"; root: string };
export type MailVia = "assistant" | "claude_connector";
export type Places = { knowledge?: Knowledge; documents?: Documents; mail?: Record<string, MailVia> };

export function readPlaces(): Places {
  return existsSync(PLACES_FILE) ? JSON.parse(readFileSync(PLACES_FILE, "utf8")) : {};
}

export function updatePlaces(patch: Partial<Places>): Places {
  const next = { ...readPlaces(), ...patch };
  mkdirSync(STATE_DIR, { recursive: true, mode: 0o700 });
  writeFileSync(PLACES_FILE, JSON.stringify(next, null, 2), { mode: 0o600 });
  return next;
}

const cloudStorage = () => join(homedir(), "Library", "CloudStorage");
export const icloudDrive = () => join(homedir(), "Library", "Mobile Documents", "com~apple~CloudDocs");
export const isWithin = (path: string, folder: string) => path === folder || path.startsWith(folder + sep);

/** Which cloud syncs this folder, by where it is on the Mac. */
export function serviceOf(path: string): { service: Service; account?: string; name: string } {
  if (isWithin(path, icloudDrive())) return { service: "icloud", name: "iCloud Drive" };
  if (path.startsWith(cloudStorage() + sep)) {
    const app = path.slice(cloudStorage().length + 1).split(sep)[0];
    const account = /^GoogleDrive-(.+)$/.exec(app)?.[1];
    if (account) return { service: "google_drive", account, name: `Google Drive of ${account}` };
    return { service: "other_cloud", name: app };
  }
  return { service: "local", name: "a folder on this Mac" };
}

/** The user's choice, unless a test or developer picks the folder with ADMIN_ASSISTANT_LOCAL_DRIVE. */
export function chosenKnowledge(): Knowledge | undefined {
  return process.env.ADMIN_ASSISTANT_LOCAL_DRIVE ? undefined : readPlaces().knowledge;
}

const inMainDrive = (k: Knowledge) => {
  const main = signedInEmail();
  return k.service === "google_drive" && !!k.account && !!main && sameAccount(k.account, main);
};

/** The top of the main account's synced Drive: the one folder the Drive connection sees the same way. */
export const isMainDrive = (k: Knowledge) => inMainDrive(k) && dirname(dirname(k.root)) === cloudStorage();

/**
 * Set if the knowledge is where the main account's Drive connection would not find it: another
 * cloud, another account, or a subfolder. Then nothing may fall back to that connection, or notes
 * would end up in two places.
 */
export function onlyOnDisk(): Knowledge | undefined {
  const k = chosenKnowledge();
  return k && !isMainDrive(k) ? k : undefined;
}

/** Can Google read the documents next to the notes (text recognition) with the main account's sign-in? */
export function googleReadsDocuments(): boolean {
  const k = chosenKnowledge();
  return !k || inMainDrive(k);
}

// ---------------------------------------------------------------- the user's own folder structure

/** The top of the user's own structure, or undefined if documents go into the assistant's folders. */
export function ownDocuments(): string | undefined {
  const d = readPlaces().documents;
  return d?.structure === "own" ? d.root : undefined;
}

/** "Documents/Finance/2026" → the folder in the user's own structure; undefined for any other path. */
export function documentsPath(path: string): string | undefined {
  const parts = path.split("/").map((s) => s.trim()).filter(Boolean);
  if (parts[0] !== DOCUMENTS) return undefined;
  const root = ownDocuments();
  if (!root) return undefined;
  if (parts.some((p) => p === "." || p === "..")) throw new Error(`Invalid path: ${path}`);
  if (!existsSync(root)) throw new Error(`The user's documents folder ${root} can't be found on this Mac. Is its cloud app running and signed in? Nothing was filed.`);
  return join(root, ...parts.slice(1));
}

// ---------------------------------------------------------------- what is on this Mac

export type FoundPlace = {
  service: Service;
  name: string;
  account?: string;
  /** Give this to storage_setup as knowledgeIn. */
  root: string;
  hasKnowledge: boolean;
  /** Names of the folders at the top, to judge whether the user has a structure of their own. */
  topFolders?: string[];
  /** Full-text search in documents and reading scans in place need the main Google account's Drive. */
  documentSearch: boolean;
  problem?: string;
};

const folders = (dir: string) =>
  readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isDirectory() && !e.name.startsWith("."))
    .map((e) => e.name.normalize())
    .sort((a, b) => a.localeCompare(b));

/** Notes of the assistant below `root`? An empty folder doesn't count. */
export function hasKnowledge(root: string): boolean {
  const dir = join(root, ASSISTANT);
  if (existsSync(join(dir, "entities.md"))) return true;
  return existsSync(join(dir, "Entities")) && folders(join(dir, "Entities")).length > 0;
}

/** "My Drive" is called differently in every language; "Shared drives" next to it is not it. */
const NOT_MY_DRIVE = /^(Shared drives|Geteilte Ablagen|Other computers|Andere Computer|Weitere Computer)$/i;

function describe(root: string): FoundPlace {
  const { service, account, name } = serviceOf(root);
  const main = signedInEmail();
  const base = { service, name, ...(account ? { account } : {}), root, documentSearch: !!account && !!main && sameAccount(account, main) };
  try {
    return { ...base, hasKnowledge: hasKnowledge(root), topFolders: folders(root).filter((f) => f !== ASSISTANT).slice(0, 40) };
  } catch (e) {
    return { ...base, hasKnowledge: false, problem: `can't be read (${(e as NodeJS.ErrnoException).code ?? "error"}): macOS may block this app; see System Settings → Privacy & Security → Files & Folders` };
  }
}

/** All cloud folders synced to this Mac. Reads names only. */
export function findPlaces(): FoundPlace[] {
  const roots: string[] = [];
  let problem: FoundPlace | undefined;
  if (existsSync(cloudStorage())) {
    try {
      for (const app of folders(cloudStorage())) {
        const dir = join(cloudStorage(), app);
        if (!app.startsWith("GoogleDrive-")) roots.push(dir);
        else {
          try {
            roots.push(...folders(dir).filter((f) => !NOT_MY_DRIVE.test(f)).map((f) => join(dir, f)));
          } catch {
            roots.push(dir); // describe() says why
          }
        }
      }
    } catch {
      problem = describe(cloudStorage());
    }
  }
  if (existsSync(icloudDrive())) roots.push(icloudDrive());
  return [...roots.map(describe), ...(problem ? [problem] : [])];
}

/** The Claude plan of the signed-in user ("team", "max", …), as Claude Code noted it; null if unknown. */
export function claudePlan(): string | null {
  try {
    const type = JSON.parse(readFileSync(join(homedir(), ".claude.json"), "utf8")).oauthAccount?.organizationType;
    return typeof type === "string" ? type.replace(/^claude_/, "") : null;
  } catch {
    return null;
  }
}

/** A folder the user named, checked. */
export function existingFolder(path: string): string {
  const p = resolve(path.replace(/^~(?=\/|$)/, homedir()));
  if (!isAbsolute(path.replace(/^~(?=\/|$)/, homedir()))) throw new Error(`Give the full path of the folder (is "${path}").`);
  if (!existsSync(p) || !statSync(p).isDirectory()) throw new Error(`There is no folder ${p}. Nothing was changed.`);
  return p;
}

// ---------------------------------------------------------------- mail accounts read by Claude's own connector

/** Addresses the user reads through Claude's Gmail connector instead of our own sign-in. */
export function connectorAccounts(): string[] {
  return Object.entries(readPlaces().mail ?? {}).filter(([, via]) => via === "claude_connector").map(([address]) => address);
}

export const viaConnector = (address: string) => connectorAccounts().some((a) => sameAccount(a, address));

export function setMailVia(address: string, via: MailVia) {
  const mail = Object.fromEntries(Object.entries(readPlaces().mail ?? {}).filter(([a]) => !sameAccount(a, address)));
  if (via === "claude_connector") mail[address.trim().toLowerCase()] = via;
  updatePlaces({ mail });
}
