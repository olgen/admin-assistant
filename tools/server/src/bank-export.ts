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

const rowKey = (id: string, date: string, amount: string) => `${id}|${date}|${amount}`;
const addDays = (day: string, n: number) => new Date(Date.parse(day) + n * 86400_000).toISOString().slice(0, 10);


const dayDiff = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400_000);

/**
 * Banks refuse a start date further back than they keep (WRONG_TRANSACTIONS_PERIOD), and the limit
 * differs per account. If `wanted` is refused, bisect between it and a month ago, so the history
 * starts within a month of the earliest date the bank accepts.
 */
async function fetchFromEarliest(uid: string, wanted: string, refresh?: boolean) {
  const get = (from: string) => bank.transactions({ account: uid, from, refresh });
  const refused = (e: unknown) => /WRONG_TRANSACTIONS_PERIOD/.test((e as Error).message);
  try {
    return { res: await get(wanted), usedFrom: wanted };
  } catch (e) {
    if (!refused(e)) throw e;
  }
  let lo = wanted;
  let hi = bank.daysAgo(30);
  let best = { res: undefined as Awaited<ReturnType<typeof get>> | undefined, usedFrom: hi };
  while (dayDiff(lo, hi) > 31) {
    const mid = addDays(lo, Math.floor(dayDiff(lo, hi) / 2));
    try {
      best = { res: await get(mid), usedFrom: mid };
      hi = mid;
    } catch (e) {
      if (!refused(e)) throw e;
      lo = mid;
    }
  }
  if (!best.res) best = { res: await get(hi), usedFrom: hi };
  return best as { res: Awaited<ReturnType<typeof get>>; usedFrom: string };
}

/**
 * Export booked transactions of `account` (default: all connected accounts) into
 * `<folder>/transactions.csv` and `<folder>/YYYY-MM.csv` inside the assistant's Drive folder.
 */
export async function exportCsv(opts: { folder: string; account?: string; from?: string; refresh?: boolean }) {
  const ld = local.localDrive();
  if (!ld) throw new Error(local.localDriveProblem() ?? "The Admin Assistant folder is not on this Mac, so the CSV files can't be written. Install the app of the cloud it is kept in (e.g. Google Drive for desktop) and let it sync the folder.");
  const dir = local.inside(ld.assistant, ...opts.folder.split("/").filter(Boolean));
  const all = join(dir, "transactions.csv");
  const existing = readRows(all);
  const known = new Set(existing.map((r) => rowKey(r.id, r.date, r.amount)));
  const accs = bank.pickAccounts(opts.account);
  const added: Row[] = [];
  const perAccount: Record<string, { askedFrom: string; delivered: number; firstDate?: string; note?: string }> = {};
  const sources: Record<string, string> = {};
  for (const acc of accs) {
    const key = acc.iban ?? acc.uid;
    const mine = existing.filter((r) => r.account === key || r.account === acc.uid);
    const latest = mine.length ? mine[mine.length - 1].date : undefined;
    const wanted = opts.from ?? (latest ? addDays(latest, -OVERLAP_DAYS) : FIRST_RUN_FROM);
    const { res, usedFrom } = await fetchFromEarliest(acc.uid, wanted, opts.refresh);
    Object.assign(sources, res.sources);
    let count = 0;
    let first: string | undefined;
    // The bank's ids are not unique (a refund shares its payment's id; two identical payments on one day
    // have the same fingerprint), so a row is identified by id, date and amount, and the n-th identical
    // one gets "~n" after its id. The bank delivers whole days, so the numbering is the same on every run.
    const occurrence = new Map<string, number>();
    for (const t of res.transactions) {
      if (t.status && t.status !== "BOOK") continue; // pending ones aren't final yet; they come with a later run
      count++;
      if (!first || t.date < first) first = t.date;
      const amount = t.amount.toFixed(2);
      const base = rowKey(t.id, t.date, amount);
      const n = (occurrence.get(base) ?? 0) + 1;
      occurrence.set(base, n);
      const id = n > 1 ? `${t.id}~${n}` : t.id;
      if (known.has(rowKey(id, t.date, amount))) continue;
      known.add(rowKey(id, t.date, amount));
      added.push({
        date: t.date,
        amount,
        currency: t.currency,
        counterparty: t.counterparty ?? "",
        counterparty_iban: t.counterpartyIban ?? "",
        text: t.text,
        status: t.status ?? "",
        account: t.accountIban ?? t.account,
        id,
      });
    }
    perAccount[key] = { askedFrom: usedFrom, delivered: count, firstDate: first, note: usedFrom !== wanted ? `the bank refuses ${wanted}; earliest it accepted is about ${usedFrom}` : undefined };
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
    firstDate: [...existing, ...added].reduce((m, r) => (!m || r.date < m ? r.date : m), ""),
    lastDate: [...existing, ...added].reduce((m, r) => (r.date > m ? r.date : m), ""),
    perAccount,
    monthFilesWritten: monthsWritten,
    sources,
    note: "The history reaches back only as far as the bank delivers it.",
  };
}
