// Bills: is a bill already paid (matched against bank transactions), and a
// prefilled transfer for the user to confirm in their own banking app.
//
// Nothing here moves money. payment_prepare makes an EPC QR code ("GiroCode",
// EPC069-12): the user scans it in the banking app (N26, Revolut, any German
// bank), checks the transfer there and confirms it with the bank's own
// security step. That confirmation is the approval; the model never has it.

import QRCode from "qrcode";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { FILES_DIR } from "./store.ts";
import type { Tx } from "./bank.ts";

export const PAYMENTS_DIR = join(FILES_DIR, "payments");

// ---------------------------------------------------------------- IBAN

export function normIban(iban: string): string {
  return iban.replace(/\s+/g, "").toUpperCase();
}

/** ISO 13616 check: country code, check digits, mod 97. */
export function ibanValid(iban: string): boolean {
  const s = normIban(iban);
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(s)) return false;
  if (s.startsWith("DE") && s.length !== 22) return false;
  return mod97(s.slice(4) + s.slice(0, 4)) === 1;
}

export function formatIban(iban: string): string {
  return normIban(iban).replace(/(.{4})/g, "$1 ").trim();
}

/** ISO 11649 creditor reference ("RF…"), which goes into the structured reference field. */
function isCreditorReference(ref: string): boolean {
  const s = ref.replace(/\s+/g, "").toUpperCase();
  if (!/^RF\d{2}[A-Z0-9]{1,21}$/.test(s)) return false;
  return mod97(s.slice(4) + s.slice(0, 4)) === 1;
}

function mod97(s: string): number {
  let rem = 0;
  for (const ch of s) {
    const v = /\d/.test(ch) ? ch : String(ch.charCodeAt(0) - 55);
    for (const d of v) rem = (rem * 10 + Number(d)) % 97;
  }
  return rem;
}

// ---------------------------------------------------------------- EPC QR code

export type Transfer = {
  name: string;
  iban: string;
  bic?: string;
  amount: number;
  /** Invoice number, customer number or creditor reference: what goes in "Verwendungszweck". */
  reference: string;
};

/** The EPC QR payload (version 002, UTF-8, SEPA credit transfer). Throws on data a bank app would reject. */
export function epcPayload(t: Transfer): { payload: string; remittance: string; structured: boolean } {
  const name = t.name.trim().replace(/\s+/g, " ");
  if (!name) throw new Error("The payee's name is missing.");
  if (name.length > 70) throw new Error(`The payee's name is longer than 70 characters: shorten it (as on the invoice).`);
  const iban = normIban(t.iban);
  if (!ibanValid(iban)) throw new Error(`${t.iban} isn't a valid IBAN (check digits don't match). Check it against the invoice.`);
  const bic = (t.bic ?? "").replace(/\s+/g, "").toUpperCase();
  if (bic && !/^[A-Z]{6}[A-Z0-9]{2}([A-Z0-9]{3})?$/.test(bic)) throw new Error(`${t.bic} isn't a valid BIC.`);
  if (!(t.amount >= 0.01 && t.amount <= 999999999.99)) throw new Error("The amount must be between 0.01 and 999,999,999.99 EUR.");
  const amount = `EUR${t.amount.toFixed(2)}`;
  const ref = t.reference.trim().replace(/\s+/g, " ");
  if (!ref) throw new Error("The reference (Verwendungszweck) is missing: use the invoice or customer number the invoice asks for.");
  const structured = isCreditorReference(ref);
  if (!structured && ref.length > 140) throw new Error("The reference is longer than 140 characters.");
  const lines = ["BCD", "002", "1", "SCT", bic, name, iban, amount, "", structured ? ref.replace(/\s+/g, "").toUpperCase() : "", structured ? "" : ref];
  const payload = lines.join("\n");
  if (Buffer.byteLength(payload, "utf8") > 331) throw new Error("The transfer data is too long for a GiroCode (331 bytes): shorten the reference.");
  return { payload, remittance: ref, structured };
}

function slug(s: string) {
  return s.replace(/[^\p{L}\p{N} ._-]+/gu, "").replace(/\s+/g, " ").trim().slice(0, 60) || "payment";
}

function escapeHtml(s: string) {
  return s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
}

/** Write the GiroCode as PNG (to scan from a screenshot or photo) and as a page with the transfer details. */
export async function renderGiroCode(t: Transfer, opts: { dueDate?: string; bill?: string; warnings: string[] }) {
  const { payload, remittance } = epcPayload(t);
  mkdirSync(PAYMENTS_DIR, { recursive: true, mode: 0o700 });
  const base = join(PAYMENTS_DIR, `${new Date().toISOString().slice(0, 10)} ${slug(t.name)} ${t.amount.toFixed(2)} ${normIban(t.iban).slice(-4)}`);
  const qr = { errorCorrectionLevel: "M" as const, margin: 4 };
  await QRCode.toFile(`${base}.png`, payload, { ...qr, type: "png", width: 600 });
  const svg = await QRCode.toString(payload, { ...qr, type: "svg" });
  const rows: [string, string][] = [
    ["Payee", t.name],
    ["IBAN", formatIban(t.iban)],
    ...(t.bic ? [["BIC", t.bic] as [string, string]] : []),
    ["Amount", `${t.amount.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} EUR`],
    ["Reference", remittance],
    ...(opts.dueDate ? [["Due", opts.dueDate] as [string, string]] : []),
    ...(opts.bill ? [["Bill", opts.bill] as [string, string]] : []),
  ];
  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Transfer to ${escapeHtml(t.name)}</title>
<style>body{font:16px -apple-system,system-ui,sans-serif;max-width:640px;margin:32px auto;padding:0 16px;color:#111}
.qr{width:320px;height:320px}table{border-collapse:collapse;margin:16px 0}td{padding:6px 12px 6px 0;vertical-align:top}
td:first-child{color:#666}.warn{background:#fff4d6;border:1px solid #e6c35c;padding:10px 12px;border-radius:6px;margin:8px 0}
p.note{color:#444}</style></head><body>
<h2>Transfer to ${escapeHtml(t.name)}</h2>
${opts.warnings.map((w) => `<div class="warn">${escapeHtml(w)}</div>`).join("\n")}
<div class="qr">${svg}</div>
<table>${rows.map(([k, v]) => `<tr><td>${escapeHtml(k)}</td><td><b>${escapeHtml(v)}</b></td></tr>`).join("")}</table>
<p class="note">Scan this code in your banking app (N26: Transfer → scan the code; most German banking apps: "GiroCode" or "Foto-Überweisung").
Check payee, IBAN, amount and reference against the invoice before you confirm. The bank then checks the payee's name against the IBAN.</p>
</body></html>`;
  writeFileSync(`${base}.html`, html);
  return { png: `${base}.png`, page: `${base}.html`, payload, remittance };
}

// ---------------------------------------------------------------- matching bills to transactions

export type Bill = {
  payee?: string;
  iban?: string;
  amount?: number;
  references?: string[];
  invoiceDate?: string;
  dueDate?: string;
  /** For a direct debit: the creditor's SEPA creditor id (Gläubiger-ID) and the mandate reference. */
  creditorId?: string;
  mandateReference?: string;
};

export function normRef(s: string): string {
  return s.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

const LEGAL_FORMS = new Set(["gmbh", "mbh", "ag", "kg", "ug", "ohg", "ev", "se", "co", "und", "the", "ltd", "inc", "bank", "deutschland", "germany", "haftungsbeschrankt"]);

/** Lower case without accents; "Müller" and the bank's "MUELLER" come out the same. For comparing only. */
function fold(s: string): string {
  return s.toLowerCase().replace(/ß/g, "ss").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/([aou])e/g, "$1");
}

function wordSet(words: string): string[] {
  return words.trim().split(/\s+/).map(fold);
}

const PLACES = wordSet(`
  berlin hamburg münchen köln frankfurt stuttgart düsseldorf leipzig dortmund essen bremen dresden hannover nürnberg
  duisburg bochum wuppertal bielefeld bonn münster mannheim karlsruhe augsburg wiesbaden mönchengladbach gelsenkirchen
  aachen braunschweig chemnitz kiel halle magdeburg freiburg krefeld mainz lübeck erfurt oberhausen rostock kassel hagen
  potsdam saarbrücken hamm ludwigshafen mülheim oldenburg osnabrück leverkusen heidelberg solingen darmstadt herne neuss
  regensburg paderborn ingolstadt offenbach würzburg fürth ulm heilbronn pforzheim wolfsburg göttingen bottrop reutlingen
  koblenz bremerhaven bergisch erlangen remscheid jena trier salzgitter moers siegen hildesheim cottbus gütersloh schwerin
  bayern sachsen anhalt hessen thüringen brandenburg niedersachsen saarland westfalen nordrhein rheinland pfalz holstein
  schleswig mecklenburg vorpommern baden württemberg wien zürich europa europe`);

/** Words many unrelated payees share: kinds of organisation, fillers. */
const GENERIC = wordSet(`
  der die das des dem den für von vom zum zur bei and for deutsche deutscher deutsches german international
  stadt landeshauptstadt gemeinde landkreis kreis bezirk bezirksamt land bund amt behörde finanzamt hauptzollamt
  landeshauptkasse bundeskasse stadtkasse gerichtskasse amtsgericht landgericht justizkasse
  industrie handel handelskammer handwerkskammer kammer verband verein stiftung universität hochschule schule
  stadtwerke wasserwerke wasserbetriebe stadtreinigung energie strom gas wasser
  sparkasse volksbank versicherung versicherungen krankenkasse krankenversicherung kasse
  immobilien hausverwaltung verwaltung verwaltungs wohnen wohnungsbau wohnungsbaugesellschaft vermietung
  praxis zahnarztpraxis arztpraxis apotheke klinik klinikum kanzlei rechtsanwalt rechtsanwälte steuerberater notar
  service services kundenservice dienstleistungen gesellschaft beteiligungs holding gruppe group company
  handels vertrieb vertriebs online shop store`);

const NOT_DISTINCTIVE = new Set([...PLACES, ...PLACES.map((w) => `${w}er`), "bremer", "munchner", ...GENERIC]);

function nameTokens(s: string): Set<string> {
  return new Set(fold(s).split(/[^a-z0-9]+/).filter((w) => w.length >= 3 && !LEGAL_FORMS.has(w)));
}

/**
 * Same payee? One shared distinctive word is enough ("Vattenfall"); a shared city or a word like
 * "Service" is not. A name made only of such words ("Stadtwerke München") must appear as a whole.
 */
export function sameName(a?: string, b?: string): boolean {
  if (!a || !b) return false;
  const ta = nameTokens(a);
  const tb = nameTokens(b);
  const shared = [...ta].filter((w) => tb.has(w));
  if (shared.some((w) => !NOT_DISTINCTIVE.has(w))) return true;
  const onlyGeneric = (t: Set<string>) => [...t].every((w) => NOT_DISTINCTIVE.has(w));
  const [small, large] = ta.size <= tb.size ? [ta, tb] : [tb, ta];
  if (!onlyGeneric(small) || shared.length !== small.size) return false;
  return small.size >= 2 || (small.size === 1 && large.size === 1);
}

export type Candidate = { tx: Tx; score: number; reasons: string[] };

function scoreTx(bill: Bill, tx: Tx): Candidate | null {
  if (tx.amount >= 0) return null; // only money going out
  if (bill.invoiceDate && tx.date && tx.date < shiftDay(bill.invoiceDate, -7)) return null;
  const text = normRef(tx.text);
  const reasons: string[] = [];
  let score = 0;
  let strong = false;
  const refs = [...new Set((bill.references ?? []).map(normRef).filter((r) => r.length >= 4))];
  const hits = refs.filter((r) => text.includes(r));
  if (hits.length) {
    score += 3 + Math.min(hits.length - 1, 1);
    strong = true;
    reasons.push(`reference ${hits.join(", ")} in the transfer text`);
  }
  for (const [label, v] of [["creditor id", bill.creditorId], ["mandate", bill.mandateReference]] as const) {
    if (v && normRef(v).length >= 4 && text.includes(normRef(v))) {
      score += 3;
      strong = true;
      reasons.push(`${label} ${v}`);
    }
  }
  if (bill.amount !== undefined && Math.abs(Math.abs(tx.amount) - bill.amount) < 0.005) {
    score += 2;
    strong = true;
    reasons.push("same amount");
  }
  if (bill.iban && tx.counterpartyIban && normIban(bill.iban) === normIban(tx.counterpartyIban)) {
    score += 2;
    reasons.push("same IBAN");
  } else if (sameName(bill.payee, tx.counterparty)) {
    // Same payee and same amount is as good as the IBAN (card and direct-debit payees often have none).
    score += reasons.includes("same amount") ? 2 : 1;
    reasons.push(`payee name "${tx.counterparty}"`);
  }
  // Without a reference, a payment long after the due date is more likely a later bill of the same
  // kind (monthly bills have the same amount): count it only as a weak match.
  const expected = bill.dueDate ?? (bill.invoiceDate ? shiftDay(bill.invoiceDate, 14) : undefined);
  if (!hits.length && expected && tx.date > shiftDay(expected, 21)) {
    score -= 2;
    reasons.push(`paid on ${tx.date}, more than 3 weeks after ${bill.dueDate ? "the due date" : "the invoice"}`);
  }
  if (!strong || score < 2) return null;
  return { tx, score, reasons };
}

function shiftDay(day: string, days: number): string {
  return new Date(Date.parse(day) + days * 86400_000).toISOString().slice(0, 10);
}

/**
 * paid: one clear match (score ≥ 4, well ahead of the next).
 * ambiguous: several equally good matches. possible: a weak match (amount or reference alone).
 */
export function matchBill(bill: Bill, txs: Tx[]) {
  const cands = txs
    .map((t) => scoreTx(bill, t))
    .filter((c): c is Candidate => !!c)
    .sort((a, b) => b.score - a.score || b.tx.date.localeCompare(a.tx.date));
  const [best, next] = cands;
  let status: "paid" | "ambiguous" | "possible" | "not_found";
  if (!best) status = "not_found";
  else if (best.score >= 4 && (!next || best.score - next.score >= 2)) status = "paid";
  else if (best.score >= 4) status = "ambiguous";
  else status = "possible";
  return { status, match: status === "paid" ? best : undefined, candidates: cands.slice(0, 5) };
}

const LOOK_BACK_DAYS = 365;

/** First day of the transactions a bill is checked against: a week before the invoice (at most two years back), or a year back. */
export function billFrom(invoiceDate?: string): string {
  const today = new Date().toISOString().slice(0, 10);
  if (!invoiceDate) return shiftDay(today, -LOOK_BACK_DAYS);
  const from = shiftDay(invoiceDate, -7);
  const oldest = shiftDay(today, -730);
  return from < oldest ? oldest : from;
}

/**
 * Transactions for preparing a payment: `bill` (from a week before the invoice) for the paid check,
 * `history` (at least a year) for what is known about the payee. One read covers both, because banks
 * allow only a few a day. If the bank refuses the long period, both are the short one.
 */
export async function transactionsForPayment(invoiceDate: string | undefined, read: (opts: { from: string }) => Promise<{ transactions: Tx[] }>) {
  const from = billFrom(invoiceDate);
  const yearBack = billFrom();
  if (from <= yearBack) {
    const { transactions } = await read({ from });
    return { bill: transactions, history: transactions };
  }
  try {
    const { transactions } = await read({ from: yearBack });
    return { bill: transactions.filter((t) => t.date >= from), history: transactions };
  } catch {
    const { transactions } = await read({ from });
    return { bill: transactions, history: transactions };
  }
}

/** The warning about the payee's IBAN, if one is due. */
export function ibanWarning(iban: string, payee: string, history: Tx[]): string | undefined {
  const h = payeeHistory(iban, payee, history);
  if (h.paymentsToThisIban) return undefined;
  if (h.otherIbansForThisName.length)
    return `Earlier payments to "${payee}" went to another IBAN (${h.otherIbansForThisName.join(", ")}). A changed IBAN is a common fraud: confirm it with the payee by phone before paying.`;
  const oldest = history.reduce((min, t) => (t.date && (!min || t.date < min) ? t.date : min), "");
  return `No earlier payment to this IBAN${oldest ? ` (bank transactions checked back to ${oldest})` : ""}: check it against the invoice.`;
}

/** What earlier payments say about a payee: seen this IBAN before? Paid the same name to another IBAN? */
export function payeeHistory(iban: string, payee: string, txs: Tx[]) {
  const want = normIban(iban);
  const out = txs.filter((t) => t.amount < 0 && t.counterpartyIban);
  const toIban = out.filter((t) => normIban(t.counterpartyIban!) === want);
  const sameNameOtherIban = out.filter((t) => normIban(t.counterpartyIban!) !== want && sameName(payee, t.counterparty));
  return {
    paymentsToThisIban: toIban.length,
    lastPaymentToThisIban: toIban[0] ? { date: toIban[0].date, amount: toIban[0].amount, name: toIban[0].counterparty } : undefined,
    otherIbansForThisName: [...new Set(sameNameOtherIban.map((t) => formatIban(t.counterpartyIban!)))],
  };
}

// ---------------------------------------------------------------- prepared payments (ledger)
//
// Every GiroCode the assistant makes is recorded here, so that when the user
// says "I paid it", payment_check can look for the transfer in the bank and
// mark the bill as paid. Kept on this computer only (mode 600).

export const LEDGER_FILE = join(PAYMENTS_DIR, "payments.json");

export type PaymentRecord = {
  id: string;
  preparedAt: string;
  payee: string;
  iban: string;
  amount: number;
  reference: string;
  references: string[];
  invoiceDate?: string;
  dueDate?: string;
  bill?: string;
  matter?: string;
  status: "open" | "paid" | "cancelled";
  paid?: { date: string; amount?: number; account?: string; transactionId?: string; how: "bank" | "user"; confirmedAt: string };
  note?: string;
};

export function readLedger(): PaymentRecord[] {
  if (!existsSync(LEDGER_FILE)) return [];
  return JSON.parse(readFileSync(LEDGER_FILE, "utf8"));
}

function writeLedger(list: PaymentRecord[]) {
  mkdirSync(PAYMENTS_DIR, { recursive: true, mode: 0o700 });
  writeFileSync(LEDGER_FILE, JSON.stringify(list, null, 2), { mode: 0o600 });
  chmodSync(LEDGER_FILE, 0o600);
}

/** Record a prepared payment; the same open payment (IBAN, amount, reference) is reused, not doubled. */
export function recordPayment(p: Omit<PaymentRecord, "id" | "preparedAt" | "status">): PaymentRecord {
  const list = readLedger();
  const same = list.find(
    (x) => x.status === "open" && normIban(x.iban) === normIban(p.iban) && Math.abs(x.amount - p.amount) < 0.005 && normRef(x.reference) === normRef(p.reference),
  );
  if (same) {
    Object.assign(same, { ...p, iban: normIban(p.iban) });
    writeLedger(list);
    return same;
  }
  const rec: PaymentRecord = {
    ...p,
    iban: normIban(p.iban),
    id: `${new Date().toISOString().slice(0, 10)}-${randomBytes(2).toString("hex")}`,
    preparedAt: new Date().toISOString(),
    status: "open",
  };
  writeLedger([...list, rec]);
  return rec;
}

export function updatePayment(id: string, patch: Partial<PaymentRecord>): PaymentRecord {
  const list = readLedger();
  const rec = list.find((x) => x.id === id);
  if (!rec) throw new Error(`No prepared payment ${id}.`);
  Object.assign(rec, patch);
  writeLedger(list);
  return rec;
}

/** The bill as matchBill sees it; only transactions from the day the code was made count. */
export function billOf(rec: PaymentRecord): Bill {
  return {
    payee: rec.payee,
    iban: rec.iban,
    amount: rec.amount,
    references: [...rec.references, rec.reference],
    invoiceDate: rec.invoiceDate,
    dueDate: rec.dueDate,
  };
}

export function noteLine(rec: PaymentRecord): string {
  const amt = rec.amount.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const how = rec.paid?.how === "bank" ? `transfer seen in the bank${rec.paid.account ? ` (${rec.paid.account})` : ""}` : "user says paid; not yet seen in the bank";
  return `- ${rec.paid?.date ?? new Date().toISOString().slice(0, 10)} Paid ${amt} EUR to ${rec.payee}, "${rec.reference}"${rec.bill ? ` (${rec.bill})` : ""}: ${how}.`;
}
