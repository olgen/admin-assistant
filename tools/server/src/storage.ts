// The tools behind the setup's questions "where should the assistant keep what it knows?"
// and "whose folder structure do your documents follow?". They only record the choice and
// create an empty assistant folder; they never move, copy or delete anything.

import { mkdirSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import * as local from "./local.ts";
import {
  ASSISTANT,
  chosenKnowledge,
  claudePlan,
  connectorAccounts,
  existingFolder,
  findPlaces,
  hasKnowledge,
  isMainDrive,
  isWithin,
  onlyOnDisk,
  readPlaces,
  serviceOf,
  updatePlaces,
  type Places,
} from "./places.ts";
import { readConfig, signedInEmail } from "./store.ts";

/** What is chosen now, for the diagnostics and the setup. */
export function storageStatus() {
  const k = chosenKnowledge();
  const folder = local.localDrive()?.assistant ?? null;
  const main = signedInEmail();
  return {
    chosenByUser: !!k,
    knowledge: k ? { ...k, name: serviceOf(k.root).name } : main ? { service: "google_drive", account: main, name: `Google Drive of ${main} (default)` } : null,
    folderOnThisMac: folder,
    documents: readPlaces().documents ?? { structure: "canonical" as const, note: "not asked yet" },
    mailThroughClaudeConnector: connectorAccounts(),
    ...(local.localDriveProblem() ? { problem: local.localDriveProblem() } : {}),
    ...(k && !folder && !local.localDriveProblem() ? { problem: `The folder ${join(k.root, ASSISTANT)} can't be found right now. Is its cloud app running and signed in?` } : {}),
  };
}

export function storageOptions() {
  const places = findPlaces();
  return { claudePlan: claudePlan(), now: storageStatus(), places, ...(places.length ? {} : { note: "No cloud folder is synced to this Mac. The knowledge can still go into the main Google account's Drive over the internet (assistant_setup)." }) };
}

export type StorageChoice = { knowledgeIn?: string; documents?: "canonical" | "own"; documentsFolder?: string; startEmpty?: boolean };

/** Record the user's choice. Everything is checked before anything is written. */
export function storageSetup(c: StorageChoice) {
  if (!c.knowledgeIn && !c.documents) throw new Error("Nothing to set: give knowledgeIn, documents, or both.");
  const patch: Partial<Places> = {};
  const warnings: string[] = [];
  const next: string[] = [];
  const before = local.localDrive()?.assistant;

  let root = chosenKnowledge()?.root;
  if (c.knowledgeIn) {
    root = existingFolder(c.knowledgeIn);
    if (basename(root) === ASSISTANT) root = dirname(root);
    const target = join(root, ASSISTANT);
    const { service, account } = serviceOf(root);
    const choice = { root, service, ...(account ? { account } : {}) };
    // The main account's Drive is where the notes are without any choice, also when it isn't synced yet.
    const samePlace = before === target || (!onlyOnDisk() && isMainDrive(choice));
    if (!samePlace && (before ? hasKnowledge(dirname(before)) : !!readConfig().assistantFolderId || !!onlyOnDisk())) {
      if (!hasKnowledge(root) && !c.startEmpty)
        throw new Error(
          `The assistant already has notes in ${before ?? "another place (Google Drive, not synced to this Mac, or a folder that can't be found right now)"}, and ${target} has none, so nothing was changed. ` +
            "With the user's yes, copy the folder there first (rsync -a --ignore-existing; the old one stays) and call this again. startEmpty: true only if the user wants to begin without the old notes.",
        );
      if (before && before !== target) next.push(`The old folder ${before} is no longer used and stays as it is. Suggest renaming it (e.g. "${ASSISTANT} (old)"), so nobody files into it by mistake.`);
    }
    patch.knowledge = choice;
    if (service === "local") warnings.push(`${root} is not in a cloud folder I know, so the notes may exist on this Mac only: no backup, no other device. Tell the user, and prefer a synced folder.`);
    if (service !== "google_drive") next.push("Searching inside documents and Google's text recognition only work for documents in the main Google account's Drive. Notes, matters, letters and filing work here too.");
  }

  if (c.documents === "own") {
    if (!c.documentsFolder) throw new Error("For the user's own structure give documentsFolder, the top folder of it. Nothing was changed.");
    const docs = existingFolder(c.documentsFolder);
    const assistant = root ? join(root, ASSISTANT) : before;
    if (assistant && isWithin(docs, assistant)) throw new Error(`${docs} is inside the assistant's own folder. Choose the user's folder, or the canonical structure. Nothing was changed.`);
    if (serviceOf(docs).service === "local") warnings.push(`${docs} is not in a cloud folder I know, so the documents may exist on this Mac only.`);
    patch.documents = { structure: "own", root: docs };
    next.push("Look at the folders there (names only), propose how entities and kinds of documents map to them, and write what the user agrees to into filing.md (notes_write).");
  } else if (c.documents) patch.documents = { structure: "canonical" };

  updatePlaces(patch);
  local.resetLocalDrive();
  if (patch.knowledge) {
    // In the main account's Drive, assistant_setup finds or creates the folder: two would sync into two of the same name.
    if (onlyOnDisk()) mkdirSync(join(root!, ASSISTANT, "Entities"), { recursive: true });
    else next.unshift("Call assistant_setup: it finds or creates the folder in Drive.");
    local.resetLocalDrive();
  }
  return { ...storageStatus(), ...(warnings.length ? { warnings } : {}), ...(next.length ? { next } : {}) };
}
