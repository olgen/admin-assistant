// Read-only access to the user's bank accounts through Enable Banking
// (https://enablebanking.com), a licensed PSD2 account information provider.
// Its "restricted mode" is meant for an individual's own accounts: the user
// creates an application in Enable Banking's control panel, links their own
// accounts to it, and keeps the application's private key on this computer.
//
// Nothing here can move money. The bank sign-in is the bank's own (for N26:
// confirm in the N26 app) and gives read access for up to 180 days.
//
// Kept in ~/.admin-assistant/bank/ (mode 600): enablebanking.json (application
// id, redirect URL), enablebanking.pem (private key), sessions.json (bank
// consents and their accounts), pending.json (a sign-in waiting for the bank), transactions/<account>.json (a cache, so the
// bank isn't asked more often than needed; PSD2 allows few unattended calls a day).

import { createHash, createSign, randomBytes } from "node:crypto";
import { createServer, type Server } from "node:http";
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { networkInterfaces } from "node:os";
import { STATE_DIR } from "./store.ts";

export const BANK_DIR = join(STATE_DIR, "bank");
const CONFIG_FILE = join(BANK_DIR, "enablebanking.json");
const KEY_FILE = join(BANK_DIR, "enablebanking.pem");
const SESSIONS_FILE = join(BANK_DIR, "sessions.json");
const TX_DIR = join(BANK_DIR, "transactions");
/** The sign-in waiting for the bank's answer, so the answer can be given to a restarted tool server. */
const PENDING_FILE = join(BANK_DIR, "pending.json");
const API = "https://api.enablebanking.com";
/** Transactions fetched within this time are served from the cache. */
const CACHE_MS = 6 * 3600_000;
const WAIT_MS = 15 * 60_000;

type BankConfig = { applicationId: string; redirectUrl?: string };

export type BankAccount = { uid: string; iban?: string; name?: string; currency?: string };
type BankSession = {
  sessionId: string;
  bank: { name: string; country: string };
  validUntil: string;
  createdAt: string;
  accounts: BankAccount[];
};

/** One bank transaction, the same shape for every bank. Amounts out of the account are negative. */
export type Tx = {
  id: string;
  account: string;
  accountIban?: string;
  date: string;
  amount: number;
  currency: string;
  status?: string;
  counterparty?: string;
  counterpartyIban?: string;
  text: string;
};

function ensureDir(dir: string) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
}

function writePrivate(file: string, data: string) {
  writeFileSync(file, data, { mode: 0o600 });
  chmodSync(file, 0o600);
}

function readJson<T>(file: string, fallback: T): T {
  if (!existsSync(file)) return fallback;
  return JSON.parse(readFileSync(file, "utf8")) as T;
}

function readBankConfig(): BankConfig | null {
  const c = readJson<BankConfig | null>(CONFIG_FILE, null);
  return c?.applicationId && existsSync(KEY_FILE) ? c : null;
}

export function isConfigured(): boolean {
  return !!readBankConfig();
}

// ---------------------------------------------------------------- API

function b64url(data: string | Buffer): string {
  return Buffer.from(data).toString("base64url");
}

/** A short-lived token signed with the application's key (RS256, as Enable Banking requires). */
function token(cfg: BankConfig): string {
  const now = Math.floor(Date.now() / 1000);
  const head = b64url(JSON.stringify({ typ: "JWT", alg: "RS256", kid: cfg.applicationId }));
  const body = b64url(JSON.stringify({ iss: "enablebanking.com", aud: "api.enablebanking.com", iat: now, exp: now + 3600 }));
  const sig = createSign("RSA-SHA256").update(`${head}.${body}`).sign(readFileSync(KEY_FILE, "utf8"));
  return `${head}.${body}.${b64url(sig)}`;
}

async function api<T = any>(method: string, path: string, body?: unknown, extraHeaders: Record<string, string> = {}): Promise<T> {
  const cfg = readBankConfig();
  if (!cfg) throw new Error("The bank connection isn't set up. The setup-check skill explains how (Enable Banking application, then bank_sign_in).");
  const res = await fetch(API + path, {
    method,
    headers: { authorization: `Bearer ${token(cfg)}`, "content-type": "application/json", accept: "application/json", ...extraHeaders },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let data: any = text;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {}
  if (!res.ok) {
    const code = data?.error ?? data?.code ?? res.status;
    const msg = data?.message ?? data?.detail ?? (typeof data === "string" ? data.slice(0, 300) : JSON.stringify(data).slice(0, 300));
    const err = new Error(`Enable Banking ${method} ${path.split("?")[0]}: ${code} ${msg}`);
    (err as any).code = String(code);
    throw err;
  }
  return data as T;
}

/**
 * Save the application id and copy its private key into ~/.admin-assistant/bank/,
 * then ask Enable Banking about the application (checks key and id).
 */
export async function configure(opts: { applicationId: string; privateKeyPath?: string; redirectUrl?: string }) {
  ensureDir(BANK_DIR);
  if (opts.privateKeyPath) {
    const key = readFileSync(opts.privateKeyPath, "utf8");
    if (!/-----BEGIN (RSA )?PRIVATE KEY-----/.test(key)) throw new Error(`${opts.privateKeyPath} isn't a PEM private key.`);
    writePrivate(KEY_FILE, key);
  }
  if (!existsSync(KEY_FILE)) throw new Error("No private key yet: pass privateKeyPath (the .pem file Enable Banking's control panel downloaded).");
  const prev = readJson<Partial<BankConfig>>(CONFIG_FILE, {});
  writePrivate(CONFIG_FILE, JSON.stringify({ ...prev, applicationId: opts.applicationId, redirectUrl: opts.redirectUrl ?? prev.redirectUrl }, null, 2));
  const app = await api("GET", "/application");
  const cfg = readBankConfig()!;
  if (!cfg.redirectUrl && Array.isArray(app.redirect_urls) && app.redirect_urls.length) {
    cfg.redirectUrl = pickRedirect(app.redirect_urls);
    writePrivate(CONFIG_FILE, JSON.stringify(cfg, null, 2));
  }
  return {
    applicationId: cfg.applicationId,
    environment: app.environment,
    active: app.active,
    redirectUrl: cfg.redirectUrl,
    registeredRedirectUrls: app.redirect_urls,
    keyFile: KEY_FILE,
  };
}

/** Prefer a loopback address (the tool can receive the bank's answer itself). */
function pickRedirect(urls: string[]): string {
  return urls.find((u) => isLoopback(u)) ?? urls[0];
}

function isLoopback(u: string): boolean {
  try {
    const url = new URL(u);
    return url.protocol === "http:" && ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname);
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------- banks and sign-in

type Aspsp = { name: string; country: string; maximum_consent_validity?: number; psu_types?: string[] };

export async function findBank(name: string, country: string): Promise<Aspsp> {
  const res = await api<{ aspsps: Aspsp[] }>("GET", `/aspsps?country=${encodeURIComponent(country.toUpperCase())}`);
  const all = res.aspsps ?? [];
  const want = name.trim().toLowerCase();
  const exact = all.find((a) => a.name.toLowerCase() === want);
  if (exact) return exact;
  const close = all.filter((a) => a.name.toLowerCase().includes(want));
  if (close.length === 1) return close[0];
  const names = (close.length ? close : all).map((a) => a.name);
  throw new Error(
    `No bank called "${name}" in ${country.toUpperCase()} at Enable Banking. ${close.length ? "Did you mean" : "Banks there"}: ${names.slice(0, 40).join(", ")}${names.length > 40 ? ", …" : ""}`,
  );
}

export type BankSignInResult =
  | { ok: true; bank: string; validUntil: string; accounts: BankAccount[] }
  | { ok: false; error: string };

type PendingSignIn = {
  url: string;
  state: string;
  bank: Aspsp;
  listening: boolean;
  done: Promise<BankSignInResult>;
  finish: (r: BankSignInResult) => void;
  server?: Server;
};

let pending: PendingSignIn | null = null;

export let lastBankSignIn: { at: number; result: BankSignInResult } | null = null;

/** Start the bank's consent page, or return the one already waiting (fresh: false). */
export async function startBankSignIn(opts: { bank: string; country: string; psuType: "personal" | "business" }) {
  if (pending) return { url: pending.url, done: pending.done, listening: pending.listening, fresh: false, bank: pending.bank.name };
  const cfg = readBankConfig();
  if (!cfg) throw new Error("The bank connection isn't set up yet: call bank_sign_in with applicationId and privateKeyPath first.");
  if (!cfg.redirectUrl) throw new Error("No redirect URL: register one for the application in Enable Banking's control panel, then pass it as redirectUrl.");
  const bank = await findBank(opts.bank, opts.country);
  const maxSeconds = Math.min(bank.maximum_consent_validity ?? 90 * 86400, 180 * 86400);
  const validUntil = new Date(Date.now() + maxSeconds * 1000 - 3600_000).toISOString();
  const state = randomBytes(16).toString("hex");
  const auth = await api<{ url: string }>("POST", "/auth", {
    access: { valid_until: validUntil },
    aspsp: { name: bank.name, country: bank.country },
    state,
    redirect_url: cfg.redirectUrl,
    psu_type: opts.psuType,
  });

  let finish!: (r: BankSignInResult) => void;
  const done = new Promise<BankSignInResult>((resolve) => (finish = resolve));
  const entry: PendingSignIn = { url: auth.url, state, bank, listening: false, done, finish };

  // A loopback redirect URL: receive the bank's answer here. Otherwise the user
  // passes the address the browser ended on (finishBankSignIn).
  if (isLoopback(cfg.redirectUrl)) {
    const target = new URL(cfg.redirectUrl);
    const server = createServer(async (req, res) => {
      const url = new URL(req.url ?? "/", target.origin);
      if (url.pathname !== target.pathname) return void res.writeHead(404).end();
      const r = await complete(url);
      res.writeHead(r.ok ? 200 : 400, { "content-type": "text/html; charset=utf-8" });
      res.end(r.ok ? "<h2>The bank is connected.</h2><p>You can close this window and go back to Claude.</p>" : `<h2>The bank connection failed.</h2><p>${escapeHtml(r.error)}</p>`);
    });
    const port = Number(target.port || 80);
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(port, target.hostname === "localhost" ? "127.0.0.1" : target.hostname.replace(/^\[|\]$/g, ""), resolve);
    }).catch((err) => {
      throw new Error(`Can't listen on ${cfg.redirectUrl} (${(err as Error).message}). Is another program using port ${port}?`);
    });
    entry.server = server;
    entry.listening = true;
  }

  pending = entry;
  writePrivate(PENDING_FILE, JSON.stringify({ state, bank, startedAt: new Date().toISOString() }));
  const timer = setTimeout(() => finish({ ok: false, error: "timed out after 15 minutes" }), WAIT_MS);
  done.then((result) => (lastBankSignIn = { at: Date.now(), result }));
  done.finally(() => {
    clearTimeout(timer);
    if (entry.server) setTimeout(() => entry.server!.close(), 500);
    if (pending === entry) pending = null;
  });
  return { url: auth.url, done, listening: entry.listening, fresh: true, bank: bank.name };
}

/** Finish the waiting sign-in with the address the browser was sent back to. */
export async function finishBankSignIn(redirectedTo: string): Promise<BankSignInResult> {
  let url: URL;
  try {
    url = new URL(redirectedTo.trim());
  } catch {
    return { ok: false, error: "That isn't a web address. Copy the whole address from the browser's address bar." };
  }
  if (!pending) {
    // Started by an earlier tool server (e.g. before a new session): its state is on disk.
    const saved = readJson<{ state: string; bank: Aspsp; startedAt: string } | null>(PENDING_FILE, null);
    if (!saved || Date.now() - Date.parse(saved.startedAt) > WAIT_MS)
      return { ok: false, error: "No bank sign-in is waiting (or it is older than 15 minutes). Start a new one with bank_sign_in and bank." };
    let finish!: (r: BankSignInResult) => void;
    const done = new Promise<BankSignInResult>((resolve) => (finish = resolve));
    pending = { url: "", state: saved.state, bank: saved.bank, listening: false, done, finish };
    done.then((result) => (lastBankSignIn = { at: Date.now(), result }));
  }
  const r = await complete(url);
  if (r.ok || !/state mismatch/.test(r.error)) pending = null;
  return r;
}

async function complete(url: URL): Promise<BankSignInResult> {
  const entry = pending;
  if (!entry) return { ok: false, error: "No bank sign-in is waiting." };
  if (url.searchParams.get("state") !== entry.state) return { ok: false, error: "The answer doesn't belong to this sign-in (state mismatch)." };
  const code = url.searchParams.get("code");
  let result: BankSignInResult;
  if (!code) {
    result = { ok: false, error: [url.searchParams.get("error"), url.searchParams.get("error_description")].filter(Boolean).join(": ") || "no code" };
  } else {
    try {
      const s = await api("POST", "/sessions", { code });
      result = { ok: true, ...saveSession(s, entry.bank) };
    } catch (err) {
      result = { ok: false, error: (err as Error).message };
    }
  }
  entry.finish(result);
  if (result.ok) rmSync(PENDING_FILE, { force: true });
  return result;
}

function saveSession(s: any, bank: Aspsp): { bank: string; validUntil: string; accounts: BankAccount[] } {
  const accounts: BankAccount[] = (s.accounts ?? []).map((a: any) =>
    typeof a === "string" ? { uid: a } : { uid: a.uid, iban: a.account_id?.iban, name: a.name ?? a.product ?? a.details, currency: a.currency },
  );
  const session: BankSession = {
    sessionId: s.session_id,
    bank: { name: s.aspsp?.name ?? bank.name, country: s.aspsp?.country ?? bank.country },
    validUntil: s.access?.valid_until,
    createdAt: new Date().toISOString(),
    accounts,
  };
  // A new consent for the same bank replaces the old one (its account ids change).
  const others = readSessions().filter((x) => !(x.bank.name === session.bank.name && x.bank.country === session.bank.country));
  ensureDir(BANK_DIR);
  writePrivate(SESSIONS_FILE, JSON.stringify([...others, session], null, 2));
  return { bank: session.bank.name, validUntil: session.validUntil, accounts };
}

function readSessions(): BankSession[] {
  return readJson<BankSession[]>(SESSIONS_FILE, []);
}

function escapeHtml(s: string) {
  return s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
}

// ---------------------------------------------------------------- accounts and transactions

export function accounts() {
  const now = Date.now();
  return readSessions().flatMap((s) =>
    s.accounts.map((a) => {
      const left = Math.floor((Date.parse(s.validUntil) - now) / 86400_000);
      return { ...a, bank: s.bank.name, consentValidUntil: s.validUntil, daysLeft: left, expired: left < 0 };
    }),
  );
}

export function status() {
  const cfg = readBankConfig();
  return {
    configured: !!cfg,
    applicationId: cfg?.applicationId,
    redirectUrl: cfg?.redirectUrl,
    accounts: accounts().map((a) => ({ bank: a.bank, iban: a.iban, name: a.name, daysLeft: a.daysLeft })),
  };
}

/** Resolve an account by uid, IBAN, last digits of the IBAN, bank name or account name. */
export function pickAccounts(account?: string) {
  const all = accounts().filter((a) => !a.expired);
  if (!account) {
    if (!accounts().length) throw new Error("No bank account is connected. Connect one with bank_sign_in.");
    if (!all.length) throw new Error("The bank consent has expired. Renew it with bank_sign_in (the bank asks for confirmation again).");
    return all;
  }
  const q = account.replace(/\s+/g, "").toLowerCase();
  const hits = all.filter(
    (a) =>
      a.uid === account ||
      (a.iban && a.iban.toLowerCase() === q) ||
      (a.iban && q.length >= 4 && a.iban.toLowerCase().endsWith(q)) ||
      a.bank.toLowerCase() === q ||
      (a.name && a.name.toLowerCase().replace(/\s+/g, "") === q),
  );
  if (!hits.length) throw new Error(`No connected account matches "${account}". Connected: ${all.map((a) => `${a.bank} ${a.iban ?? a.uid}`).join(", ") || "none"}.`);
  return hits;
}

type TxCache = { fetchedAt: string; from: string; transactions: Tx[] };

function isoDay(d: Date) {
  return d.toISOString().slice(0, 10);
}

function normalize(t: any, acc: { uid: string; iban?: string }): Tx {
  const out = t.credit_debit_indicator === "DBIT";
  const amount = Number(t.transaction_amount?.amount ?? 0) * (out ? -1 : 1);
  const party = out ? t.creditor : t.debtor;
  const partyAcc = out ? t.creditor_account : t.debtor_account;
  const text = [...(Array.isArray(t.remittance_information) ? t.remittance_information : []), t.reference_number, t.note, t.bank_transaction_code?.description]
    .filter((x) => typeof x === "string" && x.trim())
    .join(" | ");
  const date = t.booking_date ?? t.value_date ?? t.transaction_date ?? "";
  const id =
    t.transaction_id ??
    t.entry_reference ??
    createHash("sha1").update(JSON.stringify([date, amount, party?.name, partyAcc?.iban, text])).digest("hex").slice(0, 16);
  return {
    id: String(id),
    account: acc.uid,
    accountIban: acc.iban,
    date,
    amount: Math.round(amount * 100) / 100,
    currency: t.transaction_amount?.currency ?? "EUR",
    status: t.status,
    counterparty: party?.name,
    counterpartyIban: partyAcc?.iban,
    text,
  };
}

/**
 * PSU headers tell the bank the user is present (they asked in the conversation). Without them a
 * read counts as a background fetch, and many banks allow only 4 of those a day per account
 * (ASPSP_RATE_LIMIT_EXCEEDED). Every tool call here is made at the user's request.
 */
function psuHeaders(): Record<string, string> {
  const ip =
    Object.values(networkInterfaces())
      .flat()
      .find((i) => i && i.family === "IPv4" && !i.internal)?.address ?? "127.0.0.1";
  return { "psu-ip-address": ip, "psu-user-agent": "admin-assistant (Claude)" };
}

async function fetchAccount(acc: { uid: string; iban?: string }, from: string): Promise<Tx[]> {
  const out: Tx[] = [];
  let key: string | undefined;
  for (let page = 0; page < 50; page++) {
    const q = new URLSearchParams({ date_from: from });
    if (key) q.set("continuation_key", key);
    let res: any;
    try {
      res = await api("GET", `/accounts/${encodeURIComponent(acc.uid)}/transactions?${q}`, undefined, psuHeaders());
    } catch (err) {
      const code = (err as any).code;
      if (code === "EXPIRED_SESSION" || code === "REVOKED_SESSION" || code === "CLOSED_SESSION")
        throw new Error("The bank consent has expired or was revoked. Renew it with bank_sign_in.");
      if (code === "ASPSP_RATE_LIMIT_EXCEEDED" || code === "429") (err as any).rateLimited = true;
      throw err;
    }
    for (const t of res.transactions ?? []) out.push(normalize(t, acc));
    key = res.continuation_key ?? undefined;
    if (!key) break;
  }
  return out;
}

/**
 * Transactions of the connected accounts (or one account) from `from` to `to`
 * (ISO dates), newest first. Served from the cache when it is fresh and covers the range.
 */
export async function transactions(opts: { account?: string; from: string; to?: string; refresh?: boolean }) {
  const accs = pickAccounts(opts.account);
  ensureDir(TX_DIR);
  const all: Tx[] = [];
  const sources: Record<string, string> = {};
  for (const acc of accs) {
    const file = join(TX_DIR, `${acc.uid.replace(/[^A-Za-z0-9_-]/g, "_")}.json`);
    const cache = readJson<TxCache | null>(file, null);
    const fresh = cache && Date.now() - Date.parse(cache.fetchedAt) < CACHE_MS && cache.from <= opts.from;
    let txs: Tx[];
    if (fresh && !opts.refresh) {
      txs = cache!.transactions;
      sources[acc.iban ?? acc.uid] = `cache from ${cache!.fetchedAt}`;
    } else {
      // Fetch only the asked range; older cached transactions stay as they are.
      const from = cache && cache.from < opts.from ? cache.from : opts.from;
      try {
        txs = await fetchAccount(acc, opts.from);
        // Older cached transactions stay; the bank's ids aren't unique (a refund shares its payment's id), so the date counts too.
        const key = (t: Tx) => `${t.id}|${t.date}|${t.amount}`;
        const seen = new Set(txs.map(key));
        for (const t of cache?.transactions ?? []) if (t.date < opts.from && !seen.has(key(t))) txs.push(t);
        writePrivate(file, JSON.stringify({ fetchedAt: new Date().toISOString(), from, transactions: txs } satisfies TxCache));
        sources[acc.iban ?? acc.uid] = "bank";
      } catch (err) {
        if (!(err as any).rateLimited) throw err;
        if (!cache) throw new Error("The bank allows no more reads right now (rate limit). Try again in a few hours.");
        txs = cache.transactions;
        sources[acc.iban ?? acc.uid] = `cache from ${cache.fetchedAt}: the bank allows no more reads right now (rate limit), try again in a few hours`;
      }
    }
    all.push(...txs.filter((t) => t.date >= opts.from && (!opts.to || t.date <= opts.to)));
  }
  all.sort((a, b) => b.date.localeCompare(a.date));
  return { transactions: all, sources };
}

export function daysAgo(n: number): string {
  return isoDay(new Date(Date.now() - n * 86400_000));
}
