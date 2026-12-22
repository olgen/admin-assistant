// Keeps a searchable history of the user's bank transactions as CSV files in the synced Drive
// folder, next to the bank's matter (e.g. Entities/Eugen Martin/Matters/N26/Statements):
//   transactions.csv   everything the bank delivered so far, one row per booked transaction, oldest first
//   YYYY-MM.csv        the same rows, one file per month
// Each run asks the bank only for what is new (plus a safety margin for late bookings), adds new
// rows, never deletes or changes rows already there, and rewrites the files in place so Drive
// keeps earlier versions. The CSV files are the only place transactions are copied to Drive.

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import * as bank from "./bank.ts";
import * as local from "./local.ts";

const FIRST_RUN_FROM = "2023-01-01";
/** Banks book some transactions days after their date; look this far back on every later run. */
const OVERLAP_DAYS = 21;
const COLUMNS = ["date", "amount", "currency", "counterparty", "counterparty_iban", "text", "status", "account", "id"] as const;

const csvCell = (v: unknown) => {
  const s = v === undefined || v === null ? "" : String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** Parse CSV text (RFC 4180: quoted cells, doubled quotes, newlines inside quotes). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') (cell += '"'), i++;
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") (row.push(cell), (cell = ""));
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      cell = "";
      if (row.length > 1 || row[0] !== "") rows.push(row);
      row = [];
    } else cell += c;
  }
  if (cell !== "" || row.length) (row.push(cell), rows.push(row));
  return rows;
}

type Row = Record<(typeof COLUMNS)[number], string>;

function readRows(file: string): Row[] {
  if (!existsSync(file)) return [];
  const [head, ...body] = parseCsv(readFileSync(file, "utf8"));
  if (!head || head.join(",") !== COLUMNS.join(",")) throw new Error(`${file} has unexpected columns; not touching it.`);
  return body.map((r) => Object.fromEntries(COLUMNS.map((c, i) => [c, r[i] ?? ""])) as Row);
}

function toCsv(rows: Row[]): string {
  return [COLUMNS.join(","), ...rows.map((r) => COLUMNS.map((c) => csvCell(r[c])).join(","))].join("\n") + "\n";
}

function sortRows(rows: Row[]) {
  return rows.sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
}

const addDays = (day: string, n: number) => new Date(Date.parse(day) + n * 86400_000).toISOString().slice(0, 10);

/**
 * Export booked transactions of `account` (default: all connected accounts) into
 * `<folder>/transactions.csv` and `<folder>/YYYY-MM.csv` inside the assistant's Drive folder.
 */
export async function exportCsv(opts: { folder: string; account?: string; from?: string; refresh?: boolean }) {
  const ld = local.localDrive();
  if (!ld) throw new Error(local.localDriveProblem() ?? "The Google Drive folder is not synced to this Mac, so the CSV files can't be written. Install Google Drive for desktop and let it sync the Admin Assistant folder.");
  const dir = local.inside(ld.assistant, ...opts.folder.split("/").filter(Boolean));
  const all = join(dir, "transactions.csv");
  const existing = readRows(all);
  const known = new Set(existing.map((r) => r.id));
  const latest = existing.length ? existing[existing.length - 1].date : undefined;
  const from = opts.from ?? (latest ? addDays(latest, -OVERLAP_DAYS) : FIRST_RUN_FROM);

  // Banks refuse a start date that is further back than they keep (WRONG_TRANSACTIONS_PERIOD):
  // on the first run, step closer until one is accepted, so the history starts where the bank allows.
  const tries = existing.length || opts.from ? [from] : [from, ...[730, 545, 365, 270, 180, 90, 30].map(bank.daysAgo)].filter((d, i, a) => d >= from && a.indexOf(d) === i);
  let res: Awaited<ReturnType<typeof bank.transactions>> | undefined;
  let usedFrom = from;
  for (const [i, f] of tries.entries()) {
    try {
      res = await bank.transactions({ account: opts.account, from: f, refresh: opts.refresh });
      usedFrom = f;
      break;
    } catch (err) {
      if (i === tries.length - 1 || !/WRONG_TRANSACTIONS_PERIOD/.test((err as Error).message)) throw err;
    }
  }
  if (!res) throw new Error("The bank delivered no transactions.");
  const added: Row[] = [];
  for (const t of res.transactions) {
    if (t.status && t.status !== "BOOK") continue; // pending ones aren't final yet; they come with a later run
    if (known.has(t.id)) continue;
    known.add(t.id);
    added.push({
      date: t.date,
      amount: t.amount.toFixed(2),
      currency: t.currency,
      counterparty: t.counterparty ?? "",
      counterparty_iban: t.counterpartyIban ?? "",
      text: t.text,
      status: t.status ?? "",
      account: t.accountIban ?? t.account,
      id: t.id,
    });
  }

  let monthsWritten: string[] = [];
  if (added.length || !existing.length) {
    const rows = sortRows([...existing, ...added]);
    local.writeText(all, toCsv(rows));
    const months = [...new Set(added.map((r) => r.date.slice(0, 7)))].sort();
    for (const m of months) local.writeText(join(dir, `${m}.csv`), toCsv(rows.filter((r) => r.date.startsWith(m))));
    monthsWritten = months;
  }
  const rows = existing.length + added.length;
  return {
    folder: opts.folder,
    newTransactions: added.length,
    totalRows: rows,
    firstDate: (existing[0] ?? added.sort((a, b) => a.date.localeCompare(b.date))[0])?.date,
    lastDate: [...existing, ...added].reduce((m, r) => (r.date > m ? r.date : m), ""),
    askedBankFrom: usedFrom,
    monthFilesWritten: monthsWritten,
    sources: res.sources,
    note: "The history reaches back only as far as the bank delivers it.",
  };
}
