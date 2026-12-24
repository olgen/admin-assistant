// Relations waiting for the user's answer, outside the notes: a pass over many notes
// can propose dozens, and nothing goes into a note before the user has seen it.
// The user's yes or no is written into the note the relation is about (and creates the
// note of a party that has none yet). From then on the note counts, not this file.
//
//   parties:   [{name, kind, aliases, note}]           note: true → gets a note in Parties/
//   relations: [{in, type, to, kind, aliases, until, source, quote}]   in: the note's path

import { existsSync, readFileSync } from "node:fs";
import { parse } from "yaml";
import { inside, readText, writeText } from "../server/src/local.ts";
import { linkedPath, partyNote, partyPath, putRelation, readRelation, type NoteRelation, type PartyKind } from "../server/src/relations.ts";
import { nfc } from "./extract.ts";

export type Party = { name: string; kind: PartyKind; aliases?: string[]; note?: boolean };
export type Proposal = NoteRelation & { in: string };
export type Proposals = { parties: Party[]; relations: Proposal[] };

export function readProposals(file?: string): Proposals {
  if (!file || !existsSync(file)) return { parties: [], relations: [] };
  let data: any;
  try {
    data = parse(readFileSync(file, "utf8")) ?? {};
  } catch (e) {
    throw new Error(`${file} can't be read: ${(e as Error).message}`);
  }
  const list = (v: unknown): any[] => (Array.isArray(v) ? v : []);
  return {
    parties: list(data.parties).filter((p) => p?.name).map((p) => ({ ...p, name: nfc(String(p.name)), kind: p.kind === "Person" ? "Person" : "Organisation" })),
    relations: list(data.relations).map((r, i) => {
      const read = readRelation({ ...r, status: "proposed" });
      if (typeof read === "string" || typeof r.in !== "string") throw new Error(`${file} can't be read: relation ${i + 1}: ${typeof read === "string" ? read : "in is missing"}`);
      return { in: nfc(r.in), ...read };
    }),
  };
}

/** Write the user's yes or no about one relation into its note. */
export function answerRelation(o: { root: string; relationsFile?: string }, which: { in: string; type: string; to: string }, answer: "confirmed" | "rejected"): void {
  if (answer !== "confirmed" && answer !== "rejected") throw new Error("The answer must be confirmed or rejected.");
  const { parties, relations } = readProposals(o.relationsFile);
  const file = inside(o.root, which.in);
  const create = (path: string) => {
    if (existsSync(inside(o.root, path))) return;
    const party = parties.find((p) => partyPath(p.name) === path);
    if (!party) throw new Error(`There is no note at ${path}.`);
    writeText(inside(o.root, path), partyNote(party));
  };
  const proposal = relations.find((r) => r.in === which.in && r.type === which.type && r.to === which.to);
  if (!proposal && !existsSync(file)) throw new Error(`There is no note at ${which.in}.`);
  const target = linkedPath(which.to);
  if (answer === "confirmed" && target?.startsWith("Parties/")) create(target);
  if (proposal) create(which.in);
  const old = readText(file).content;
  const base = proposal ?? readRelation({ type: which.type, to: which.to, status: answer });
  if (typeof base === "string") throw new Error(base);
  // The line it was read from is in the notes already; only another note is worth naming.
  const { in: _in, quote: _quote, source, ...relation } = base as Proposal;
  const note = putRelation(old, {
    ...relation,
    ...(source && linkedPath(source) !== which.in ? { source } : {}),
    status: answer,
    by: "human:user",
    at: new Date().toISOString().replace(/\.\d+Z$/, "Z"),
  }).note;
  writeText(file, note);
}
