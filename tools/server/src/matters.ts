// The format of matter notes (see docs/design-sessions-and-knowledge.md, section 3).
//
// A matter's notes.md carries what is open as YAML front matter; its log.md next
// to it carries what happened, newest first. Both follow the Open Knowledge
// Format (OKF): `type` on every note, log.md/index.md reserved. This file is pure
// text handling (no Drive access), shared by the matter tools and the migration.

import { isMap, parseDocument, Document } from "yaml";

export const MATTER_STATUS = ["open", "waiting", "closed", "info"] as const;
export const TURN = ["user", "assistant", "other"] as const;
export const PAYMENT = ["unpaid", "prepared", "paid", "none"] as const;

export type MatterFields = {
  type: "Matter";
  title: string;
  description?: string;
  entity: string;
  /** open: something to do; waiting: the other party's turn; closed: done, with evidence; info: documents only. */
  matter_status: (typeof MATTER_STATUS)[number];
  next_action?: string;
  turn?: (typeof TURN)[number];
  /** YYYY-MM-DD. For `waiting`, the follow-up date. */
  due?: string;
  /** YYYY-MM-DD: the last day something can still be done (cancel, object, answer), when that isn't `due`. */
  deadline?: string;
  /** EUR. */
  amount?: number;
  payment?: (typeof PAYMENT)[number];
  /** The one thing the user must answer. Absent: nothing is asked. */
  question?: string;
  /** YYYY-MM-DD: when the fields were last verified against mail, scans or the bank. */
  checked?: string;
  tags?: string[];
  /** OKF: who confirmed, e.g. { by: "human:eugen", at: "2026-12-23T10:00:00Z" }. */
  verified?: { by: string; at: string }[];
};

/** `null` removes a field; `undefined` leaves it alone. */
export type FieldChanges = { [K in keyof MatterFields]?: MatterFields[K] | null };

const FRONT = /^\uFEFF?---[ \t]*\r?\n(?:([\s\S]*?)\r?\n)??---[ \t]*(?:\r?\n|$)/;

export type ParsedNote = {
  /** Whether the text starts with a front matter block (notes from before 0.21 don't). */
  hasFrontMatter: boolean;
  /** All keys, including ones this version doesn't know. */
  data: Record<string, unknown>;
  body: string;
  /** Set if the YAML can't be read; such a note must never be rewritten. */
  error?: string;
};

function split(text: string): { yaml: string; body: string } | null {
  const m = FRONT.exec(text);
  return m ? { yaml: m[1] ?? "", body: text.slice(m[0].length) } : null;
}

/** The front matter as written, lines and all; "" if there is none. */
export const frontOf = (text: string) => FRONT.exec(text)?.[0] ?? "";

export function parseNote(text: string): ParsedNote {
  const s = split(text);
  if (!s) return { hasFrontMatter: false, data: {}, body: text };
  const doc = parseDocument(s.yaml);
  if (doc.errors.length) return { hasFrontMatter: true, data: {}, body: s.body, error: doc.errors[0].message };
  if (doc.contents !== null && !isMap(doc.contents)) return { hasFrontMatter: true, data: {}, body: s.body, error: "Front matter is not a list of fields." };
  return { hasFrontMatter: true, data: (doc.toJS() ?? {}) as Record<string, unknown>, body: s.body };
}

/** Change single fields; the body, unknown keys, key order and comments stay as they are. */
export function updateFrontMatter(text: string, changes: Record<string, unknown>): string {
  const parsed = parseNote(text);
  if (parsed.error) throw new Error(`The note's front matter can't be read, so it was not changed: ${parsed.error}`);
  const s = split(text);
  const doc = s && s.yaml.trim() ? parseDocument(s.yaml) : new Document({});
  for (const [key, value] of Object.entries(changes)) {
    if (value === undefined) continue;
    if (value === null) doc.delete(key);
    else doc.set(key, value);
  }
  const body = s ? s.body : text;
  return `---\n${doc.toString({ lineWidth: 0 }).trimEnd()}\n---\n${s || body.startsWith("\n") ? "" : "\n"}${body}`;
}

/** A real calendar date in the form YYYY-MM-DD. */
export function isDate(v: unknown): v is string {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

/** Problems with a matter's fields, in plain words; empty means valid. Unknown keys are fine (OKF). */
export function validateMatter(data: Record<string, unknown>): string[] {
  const problems: string[] = [];
  const has = (k: string) => data[k] !== undefined && data[k] !== null && data[k] !== "";
  const oneOf = (k: string, allowed: readonly string[]) => {
    if (has(k) && !allowed.includes(String(data[k]))) problems.push(`${k} must be one of ${allowed.join(", ")} (is "${String(data[k])}")`);
  };
  if (data.type !== "Matter") problems.push("type must be Matter");
  for (const k of ["title", "entity", "matter_status"]) if (!has(k)) problems.push(`${k} is missing`);
  for (const k of ["title", "description", "entity", "next_action", "question"]) if (has(k) && typeof data[k] !== "string") problems.push(`${k} must be text`);
  oneOf("matter_status", MATTER_STATUS);
  oneOf("turn", TURN);
  oneOf("payment", PAYMENT);
  for (const k of ["due", "deadline", "checked"]) if (has(k) && !isDate(data[k])) problems.push(`${k} must be a date like 2026-12-31`);
  if (has("amount") && (typeof data.amount !== "number" || !Number.isFinite(data.amount))) problems.push("amount must be a number in EUR, like 229.58");
  if (data.matter_status === "open" && !has("next_action")) problems.push("an open matter needs next_action");
  if (data.matter_status === "waiting" && !has("due")) problems.push("a waiting matter needs due (the follow-up date)");
  if (data.matter_status === "closed" || data.matter_status === "info") {
    for (const k of ["next_action", "question", "deadline"]) if (has(k)) problems.push(`a matter that is ${data.matter_status} can't have ${k}`);
  }
  return problems;
}

// ---- Old status text ----

const OLD_STATUS = /^(## Status before migration \(\d{4}-\d{2}-\d{2}\)[ \t]*)(\r?\n)/gm;
export const HISTORY_ONLY = "> History only: what was open when this note was converted. It may be done by now; the fields at the top and log.md say what holds.";

/** Say under a migrated "Status" heading that it is old, so nobody takes its "open" for today's. */
export function markOldStatus(text: string): string {
  return text.replace(OLD_STATUS, (all, heading: string, eol: string, at: number, whole: string) =>
    whole.slice(at + all.length).trimStart().startsWith(HISTORY_ONLY) ? all : `${heading}${eol}${eol}${HISTORY_ONLY}${eol}`,
  );
}

// ---- index.md ----

/** Only an index.md that carries this line is ever overwritten; one without it is kept by hand (Expenses). */
export const GENERATED_MARKER = "<!-- generated by admin-assistant (matters_overview); changes here are overwritten -->";

// ---- log.md: "## YYYY-MM-DD" headings, newest first, bullets below ----

export type LogEntry = { date: string; text: string };

/** Add entries to a log.md. Existing text is kept as it is; new entries go below ones of the same day. */
export function addLogEntries(log: string, entries: LogEntry[]): string {
  const firstDay = log.search(/^## \d{4}-\d{2}-\d{2}[ \t]*$/m);
  const head = (firstDay < 0 ? log : log.slice(0, firstDay)).trim() || "# Log";
  const days = firstDay < 0 ? [] : log.slice(firstDay).split(/^(?=## \d{4}-\d{2}-\d{2}[ \t]*$)/m).map((t) => ({ date: t.slice(3, 13), text: t.trimEnd() }));
  for (const e of entries) {
    if (!isDate(e.date)) throw new Error(`Log date must look like 2026-12-31 (is "${e.date}").`);
    const line = `- ${e.text.trim().replace(/\s*\r?\n\s*/g, " ")}`;
    const day = days.find((d) => d.date === e.date);
    if (day) day.text += `\n${line}`;
    else {
      const at = days.findIndex((d) => d.date < e.date);
      days.splice(at < 0 ? days.length : at, 0, { date: e.date, text: `## ${e.date}\n\n${line}` });
    }
  }
  return [head, ...days.map((d) => d.text)].join("\n\n") + "\n";
}

// ---- Paths ----

export type MatterRef = { entity: string; matter: string };

/** "Entities/<Entity>/Matters/<Matter>" (with or without a file name) → its parts. */
export function matterRef(path: string): MatterRef {
  const p = path.split("/").map((s) => s.trim()).filter(Boolean);
  const okName = (s: string | undefined) => !!s && s !== "." && s !== "..";
  if (p[0] !== "Entities" || p[2] !== "Matters" || !okName(p[1]) || !okName(p[3]) || p.length > 5) {
    throw new Error(`Not a matter folder: "${path}". It looks like "Entities/Anna Muster/Matters/AOK".`);
  }
  return { entity: p[1], matter: p[3] };
}

export const matterFolder = (r: MatterRef) => `Entities/${r.entity}/Matters/${r.matter}`;
export const notePath = (r: MatterRef) => `${matterFolder(r)}/notes.md`;
export const logPath = (r: MatterRef) => `${matterFolder(r)}/log.md`;

/** Today's date on this computer, YYYY-MM-DD. */
export function today(now = new Date()): string {
  const two = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
}
