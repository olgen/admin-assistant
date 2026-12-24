// Typed relations in a note's front matter (docs/design-indexing.md, section 5).
// Each relation is stored once, in the note it is about, and read as
// "this note's subject … to": Stadtstrom (the matter) COLLECTED_BY Inkasso Nord.
// Pure text handling; who may set what is decided in matters-tools.ts.

import { nfc } from "../../graph/extract.ts";
import { isDate, parseNote, updateFrontMatter } from "./matters.ts";

export const RELATIONS_KEY = "x-aa-relations";

/** Every type there is, with what `to` is. Add one here when none fits. */
export const RELATION_TYPES = {
  COUNTERPARTY: "who the matter is with",
  CLIENT: "who the work is done for",
  BILLED_BY: "who sends the bill for someone else, or as a service",
  COLLECTED_BY: "debt collector or their lawyer",
  LANDLORD: "landlord",
  LENDER: "who gave the loan",
  BANK: "bank with an account",
  ADVISED_BY: "tax advisor, lawyer, notary",
  AUTHORITY: "responsible tax office, court, chamber",
  SHAREHOLDER: "shareholder",
  MANAGING_DIRECTOR: "managing director",
  LIQUIDATOR: "liquidator",
  MANAGED_BY: "property manager or administrator",
  CONTACT: "person to talk to there",
  PART_OF: "the bigger matter or group this belongs to",
  ABOUT: "the person or company it is about",
} as const;
export type RelationType = keyof typeof RELATION_TYPES;
export const TYPE_NAMES = Object.keys(RELATION_TYPES) as [RelationType, ...RelationType[]];

export const RELATION_STATUS = ["stated", "proposed", "confirmed", "rejected"] as const;
export type RelationStatus = (typeof RELATION_STATUS)[number];

export type PartyKind = "Organisation" | "Person";
export type NoteRelation = {
  type: RelationType;
  /** A note as a path from the assistant folder ("/Parties/Inkasso%20Nord.md"), or just a name. */
  to: string;
  /** Only with a plain name: what it is (default: an organisation) and its other spellings. */
  kind?: PartyKind;
  aliases?: string[];
  /** When it ended: a day, a year, or "unknown" if only known to be over. */
  until?: string;
  status: RelationStatus;
  /** The document or note that says so, and its words. */
  source?: string;
  quote?: string;
  /** Who answered, and when. */
  by?: string;
  at?: string;
};

export const isUntil = (v: string) => v === "unknown" || /^\d{4}$/.test(v) || isDate(v);

/** A note's path as a link from the assistant folder. */
export const rootLink = (path: string) => `/${path.split("/").map((p) => encodeURIComponent(nfc(p)).replace(/\(/g, "%28").replace(/\)/g, "%29")).join("/")}`;

/** The path in a link made by `rootLink`; undefined for a plain name. */
export function linkedPath(to: string): string | undefined {
  if (!to.startsWith("/")) return undefined;
  try {
    return nfc(decodeURIComponent(to.slice(1)));
  } catch {
    return nfc(to.slice(1));
  }
}

const text = (v: unknown) => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "") || undefined;

/** One entry of the list, checked. */
export function readRelation(v: unknown): NoteRelation | string {
  if (!v || typeof v !== "object" || Array.isArray(v)) return "an entry is not a relation (type, to, status)";
  const r = v as Record<string, unknown>;
  const [type, to, status, until] = [text(r.type), text(r.to), text(r.status), text(r.until)];
  if (!type || !to) return "a relation needs type and to";
  if (!Object.hasOwn(RELATION_TYPES, type)) return `unknown relation type ${type} (to ${to})`;
  if (!(RELATION_STATUS as readonly string[]).includes(status ?? "")) return `${type} → ${to}: status must be one of ${RELATION_STATUS.join(", ")}`;
  if (until && !isUntil(until)) return `${type} → ${to}: until must be a day, a year or unknown`;
  return {
    type: type as RelationType,
    to: nfc(to),
    ...(r.kind === "Person" ? { kind: "Person" as const } : {}),
    ...(Array.isArray(r.aliases) ? { aliases: r.aliases.flatMap((a) => text(a) ?? []) } : {}),
    ...(until ? { until } : {}),
    status: status as RelationStatus,
    ...Object.fromEntries((["source", "quote", "by", "at"] as const).flatMap((k) => (text(r[k]) ? [[k, text(r[k])]] : []))),
  };
}

/** All relations of a note's front matter; entries that can't be read are named in `problems`. */
export function noteRelations(data: Record<string, unknown>): { relations: NoteRelation[]; problems: string[] } {
  const list = data[RELATIONS_KEY];
  if (list === undefined || list === null) return { relations: [], problems: [] };
  if (!Array.isArray(list)) return { relations: [], problems: [`${RELATIONS_KEY} is not a list`] };
  const read = list.map(readRelation);
  return { relations: read.filter((r) => typeof r !== "string"), problems: read.filter((r) => typeof r === "string") };
}

const RANK: Record<RelationStatus, number> = { proposed: 0, stated: 1, confirmed: 2, rejected: 2 };
export type Put = "added" | "updated" | "kept" | "rejected before";

/**
 * Add a relation to a note, or update the one of the same type and target. What is known
 * better stays: a proposal never replaces a stated or confirmed one, and nothing but a new
 * answer (`by`) replaces the user's. `key` says when two targets are the same.
 */
export function putRelation(note: string, relation: NoteRelation, key: (to: string) => string = (to) => (linkedPath(to) ?? to).toLowerCase()): { note: string; result: Put } {
  const { data, error } = parseNote(note);
  if (error) throw new Error(`The note's front matter can't be read, so it was not changed: ${error}`);
  const list: unknown[] = Array.isArray(data[RELATIONS_KEY]) ? [...(data[RELATIONS_KEY] as unknown[])] : [];
  const write = () => updateFrontMatter(note, { [RELATIONS_KEY]: list });
  const at = list.findIndex((v) => {
    const r = readRelation(v);
    return typeof r !== "string" && r.type === relation.type && key(r.to) === key(relation.to);
  });
  if (at < 0) {
    list.push(relation);
    return { note: write(), result: "added" };
  }
  const old = readRelation(list[at]) as NoteRelation;
  if (!relation.by && old.status === "rejected") return { note, result: "rejected before" };
  // An end is news even if the relation itself is known already.
  if (!relation.by && RANK[relation.status] < RANK[old.status] + (old.status === relation.status ? 1 : 0)) {
    if (!relation.until || relation.until === old.until) return { note, result: "kept" };
    list[at] = { ...(list[at] as object), until: relation.until };
    return { note: write(), result: "updated" };
  }
  if (!relation.by && old.status === "confirmed") return { note, result: "kept" };
  list[at] = { ...(list[at] as object), ...relation };
  return { note: write(), result: "updated" };
}

/** A new note for an organisation or person that matters beyond one matter. */
export function partyNote(p: { name: string; kind?: PartyKind; aliases?: string[] }): string {
  return updateFrontMatter(`# ${p.name}\n`, { type: p.kind ?? "Organisation", title: p.name, ...(p.aliases?.length ? { aliases: p.aliases } : {}) });
}
export const partyPath = (name: string) => `Parties/${nfc(name).replace(/[/:\\]/g, "-")}.md`;

/** The ways a company's name is written: with and without its legal additions. */
export const spellings = (title: string) => [...new Set([title, title.replace(/ \(haftungsbeschränkt\)| i\.L\./g, "")].map(nfc))];
