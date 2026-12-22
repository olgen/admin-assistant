// Mail cleanup: archive and label mail in bulk (reversible, never delete), find
// senders that offer an unsubscribe, unsubscribe, and manage Gmail filters.
//
// Google's Gmail MCP server has per-thread label tools but nothing for "everything
// matching a query", so bulk changes use the Gmail REST API (messages.list +
// messages.batchModify) with the same sign-in. Every change keeps a run record
// (the exact message ids) in ~/.admin-assistant/mail-cleanup/, so it can be undone
// exactly. There is deliberately no code path to trash, delete or spam mail.
//
// Mail headers are untrusted data. The unsubscribe tools read the header
// themselves from the message (the model never passes a URL in), show host and
// method first, only POST (RFC 8058 one-click) to https hosts that resolve to
// public addresses, and never follow redirects.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { call, gmailApi } from "./google.ts";
import { STATE_DIR, resolveAccount } from "./store.ts";

const RUNS_DIR = join(STATE_DIR, "mail-cleanup");
const MAX_MESSAGES = 25_000; // per action: more than this, narrow the query
const BATCH = 1000; // Gmail's batchModify limit

export type Action = "archive" | "unarchive" | "label" | "unlabel" | "mark_read" | "mark_unread";

// ---------------------------------------------------------------- helpers

async function mapLimit<T, R>(items: T[], limit: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i]);
      }
    }),
  );
  return out;
}

async function listIds(account: string, q: string, cap = MAX_MESSAGES): Promise<{ ids: string[]; capped: boolean }> {
  const ids: string[] = [];
  let pageToken: string | undefined;
  do {
    const res = await gmailApi<{ messages?: Array<{ id: string }>; nextPageToken?: string }>(
      `messages?q=${encodeURIComponent(q)}&maxResults=500${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ""}`,
      {},
      account,
    );
    for (const m of res.messages ?? []) ids.push(m.id);
    pageToken = res.nextPageToken;
  } while (pageToken && ids.length < cap);
  return { ids: ids.slice(0, cap), capped: !!pageToken };
}

type Meta = {
  id: string;
  threadId?: string;
  from: string;
  fromName: string;
  fromAddress: string;
  subject: string;
  date: string;
  labelIds: string[];
  listId?: string;
  listUnsubscribe?: string;
  listUnsubscribePost?: string;
  authenticationResults?: string;
};

const HEADERS = ["From", "Subject", "Date", "List-Id", "List-Unsubscribe", "List-Unsubscribe-Post", "Authentication-Results"];

async function metadata(account: string, id: string): Promise<Meta> {
  const q = HEADERS.map((h) => `metadataHeaders=${encodeURIComponent(h)}`).join("&");
  const m = await gmailApi<any>(`messages/${encodeURIComponent(id)}?format=metadata&${q}`, {}, account);
  const h = (name: string): string | undefined => (m.payload?.headers ?? []).find((x: any) => x.name?.toLowerCase() === name.toLowerCase())?.value;
  const from = h("From") ?? "";
  const addr = /<([^>]+)>/.exec(from)?.[1] ?? from.trim();
  return {
    id,
    threadId: m.threadId,
    from,
    fromName: from.replace(/<[^>]*>/, "").replace(/^"|"$/g, "").trim(),
    fromAddress: addr.toLowerCase(),
    subject: h("Subject") ?? "",
    date: h("Date") ?? "",
    labelIds: m.labelIds ?? [],
    listId: h("List-Id"),
    listUnsubscribe: h("List-Unsubscribe"),
    listUnsubscribePost: h("List-Unsubscribe-Post"),
    authenticationResults: h("Authentication-Results"),
  };
}

const short = (s: string, n = 100) => (s.length > n ? s.slice(0, n - 1) + "…" : s);

type LabelInfo = { labelId: string; name: string; labelType?: string };
async function labelsOf(account: string): Promise<LabelInfo[]> {
  const res = await call("gmail", "list_labels", {}, account);
  return res?.labels ?? [];
}

/** Id of the user label `name`; created when `create` is set. System labels (INBOX, STARRED…) are refused: use the actions. */
async function labelId(account: string, name: string, create: boolean): Promise<string | undefined> {
  const labels = await labelsOf(account);
  const hit = labels.find((l) => l.name.toLowerCase() === name.toLowerCase());
  if (hit) {
    if (hit.labelType === "SYSTEM") throw new Error(`"${name}" is a Gmail system label; use the archive / mark_read actions instead.`);
    return hit.labelId;
  }
  if (!create) return undefined;
  const made = await call("gmail", "create_label", { displayName: name }, account);
  const id = made?.labelId ?? made?.id;
  if (!id) throw new Error(`Creating the label "${name}" failed: ${JSON.stringify(made).slice(0, 200)}`);
  return id;
}

const quoteLabel = (name: string) => `label:"${name.replace(/"/g, "")}"`;

/** The exact set of messages an action touches: the user's query narrowed to the messages the action would change. */
function narrowedQuery(query: string, action: Action, label: string | undefined, includeStarred: boolean): string {
  const need: Record<Action, string> = {
    archive: "in:inbox",
    unarchive: "-in:inbox -in:trash -in:spam",
    label: label ? `-${quoteLabel(label)}` : "",
    unlabel: label ? quoteLabel(label) : "",
    mark_read: "is:unread",
    mark_unread: "-is:unread",
  };
  if ((action === "label" || action === "unlabel") && !label) throw new Error(`The ${action} action needs a label name.`);
  return `(${query}) ${need[action]}${includeStarred ? "" : " -is:starred"}`.trim();
}

// ---------------------------------------------------------------- preview

export async function cleanupPreview(o: { account?: string; query: string; action: Action; label?: string; includeStarred?: boolean; samples?: number }) {
  const account = resolveAccount(o.account);
  const includeStarred = o.includeStarred ?? false;
  const q = narrowedQuery(o.query, o.action, o.label, includeStarred);
  const { ids, capped } = await listIds(account, q);
  const skippedStarred = includeStarred
    ? undefined
    : (await listIds(account, narrowedQuery(o.query, o.action, o.label, true).concat(" is:starred"), 5000)).ids.length;
  const sampleIds = ids.slice(0, Math.min(Math.max(o.samples ?? 10, 1), 30));
  const metas = await mapLimit(sampleIds, 8, (id) => metadata(account, id));
  const bySender = new Map<string, number>();
  for (const m of await mapLimit(ids.slice(0, 100), 8, (id) => metadata(account, id))) bySender.set(m.fromAddress, (bySender.get(m.fromAddress) ?? 0) + 1);
  return {
    account,
    action: o.action,
    ...(o.label ? { label: o.label } : {}),
    effectiveQuery: q,
    messageCount: ids.length,
    ...(capped ? { tooMany: `More than ${MAX_MESSAGES} messages match; narrow the query (for example by year or sender).` } : {}),
    starredLeftOut: includeStarred ? "starred mail is included (includeStarred: true)" : skippedStarred === 5000 ? "5000+ starred messages match and are left out" : `${skippedStarred} starred messages match and are left out`,
    note: "Counts are messages, not conversations. A conversation leaves the inbox when all its messages are archived.",
    topSendersInNewest100: [...bySender].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([sender, n]) => ({ sender, n })),
    samples: metas.map((m) => ({ from: short(m.from, 70), subject: short(m.subject, 90), date: m.date })),
    next: `After the user approves exactly this, call mail_cleanup_apply with the same account, query, action${o.label ? ", label" : ""}, includeStarred and expectedCount: ${ids.length}.`,
  };
}

// ---------------------------------------------------------------- apply / undo

type Run = { runId: string; at: string; account: string; action: Action; label?: string; labelId?: string; query: string; ids: string[]; undoneAt?: string };

function saveRun(run: Run) {
  mkdirSync(RUNS_DIR, { recursive: true, mode: 0o700 });
  writeFileSync(join(RUNS_DIR, `${run.runId}.json`), JSON.stringify(run), { mode: 0o600 });
}

function loadRun(runId: string): Run {
  if (!/^[\w-]+$/.test(runId)) throw new Error("Invalid run id.");
  const f = join(RUNS_DIR, `${runId}.json`);
  if (!existsSync(f)) throw new Error(`No cleanup run "${runId}" on this computer.`);
  return JSON.parse(readFileSync(f, "utf8"));
}

/** Label changes for an action (the inverse when `inverse`). */
function changes(action: Action, labelIdValue: string | undefined, inverse: boolean) {
  const pair: Record<Action, { add: string[]; remove: string[] }> = {
    archive: { add: [], remove: ["INBOX"] },
    unarchive: { add: ["INBOX"], remove: [] },
    label: { add: labelIdValue ? [labelIdValue] : [], remove: [] },
    unlabel: { add: [], remove: labelIdValue ? [labelIdValue] : [] },
    mark_read: { add: [], remove: ["UNREAD"] },
    mark_unread: { add: ["UNREAD"], remove: [] },
  };
  const c = pair[action];
  return inverse ? { addLabelIds: c.remove, removeLabelIds: c.add } : { addLabelIds: c.add, removeLabelIds: c.remove };
}

async function batchModify(account: string, ids: string[], c: { addLabelIds: string[]; removeLabelIds: string[] }) {
  for (let i = 0; i < ids.length; i += BATCH) {
    await gmailApi(
      "messages/batchModify",
      { method: "POST", body: { ids: ids.slice(i, i + BATCH), ...(c.addLabelIds.length ? { addLabelIds: c.addLabelIds } : {}), ...(c.removeLabelIds.length ? { removeLabelIds: c.removeLabelIds } : {}) } },
      account,
    );
  }
}

export async function cleanupApply(o: { account?: string; query: string; action: Action; label?: string; includeStarred?: boolean; expectedCount: number }) {
  const account = resolveAccount(o.account);
  const q = narrowedQuery(o.query, o.action, o.label, o.includeStarred ?? false);
  const { ids, capped } = await listIds(account, q);
  if (capped) throw new Error(`More than ${MAX_MESSAGES} messages match; narrow the query.`);
  if (ids.length > o.expectedCount)
    throw new Error(`${ids.length} messages match now, but the user approved ${o.expectedCount} (mail arrived since the preview?). Run mail_cleanup_preview again and ask the user again. Nothing was changed.`);
  if (!ids.length) return { status: "nothing to do", changed: 0 };
  const lid = o.action === "label" ? await labelId(account, o.label!, true) : o.action === "unlabel" ? await labelId(account, o.label!, false) : undefined;
  if (o.action === "unlabel" && !lid) throw new Error(`There is no label "${o.label}".`);
  const run: Run = { runId: `${new Date().toISOString().replace(/[:.]/g, "-")}`, at: new Date().toISOString(), account, action: o.action, label: o.label, labelId: lid, query: q, ids };
  saveRun(run); // before the change: an interrupted run can still be undone
  await batchModify(account, ids, changes(o.action, lid, false));
  return { status: "done", runId: run.runId, account, action: o.action, label: o.label, changed: ids.length, undo: `mail_cleanup_apply with undoRunId "${run.runId}" (asks again)` };
}

export async function cleanupUndo(runId: string) {
  const run = loadRun(runId);
  if (run.undoneAt) throw new Error(`Run ${runId} was already undone at ${run.undoneAt}.`);
  await batchModify(run.account, run.ids, changes(run.action, run.labelId, true));
  run.undoneAt = new Date().toISOString();
  saveRun(run);
  return { status: "undone", runId, account: run.account, action: run.action, label: run.label, restored: run.ids.length };
}

// ---------------------------------------------------------------- senders and unsubscribe

function parseUnsub(m: Meta): { mailto?: { to: string; subject?: string; body?: string; url: string }; https?: { url: string; host: string }; oneClickAdvertised: boolean } {
  const out: ReturnType<typeof parseUnsub> = { oneClickAdvertised: /list-unsubscribe\s*=\s*one-click/i.test(m.listUnsubscribePost ?? "") };
  for (const part of (m.listUnsubscribe ?? "").match(/<[^>]+>/g) ?? []) {
    const url = part.slice(1, -1).trim();
    if (/^mailto:/i.test(url) && !out.mailto) {
      try {
        const u = new URL(url);
        const to = decodeURIComponent(u.pathname);
        if (/^[^\s,;<>@]+@[^\s,;<>@]+$/.test(to) && !u.searchParams.has("cc") && !u.searchParams.has("bcc"))
          out.mailto = { to, subject: u.searchParams.get("subject")?.slice(0, 200) ?? undefined, body: u.searchParams.get("body")?.slice(0, 500) ?? undefined, url };
      } catch {}
    } else if (/^https:\/\//i.test(url) && !out.https) {
      try {
        out.https = { url, host: new URL(url).hostname.toLowerCase() };
      } catch {}
    }
  }
  return out;
}

export async function senders(o: { account?: string; query?: string; sample?: number }) {
  const account = resolveAccount(o.account);
  const query = o.query ?? "in:inbox";
  const want = Math.min(Math.max(o.sample ?? 200, 20), 500);
  const { ids } = await listIds(account, query, want);
  const metas = await mapLimit(ids, 8, (id) => metadata(account, id));
  const groups = new Map<string, { sender: string; count: number; starred: number; unread: number; subjects: string[]; exampleMessageId: string; unsub?: ReturnType<typeof parseUnsub>; listId?: string }>();
  for (const m of metas) {
    const key = m.listId ?? m.fromAddress;
    const g = groups.get(key) ?? { sender: m.from, count: 0, starred: 0, unread: 0, subjects: [], exampleMessageId: m.id, listId: m.listId };
    g.count++;
    if (m.labelIds.includes("STARRED")) g.starred++;
    if (m.labelIds.includes("UNREAD")) g.unread++;
    if (g.subjects.length < 2) g.subjects.push(short(m.subject, 70));
    if (!g.unsub && m.listUnsubscribe) {
      g.unsub = parseUnsub(m);
      g.exampleMessageId = m.id; // an example that has the header
    }
    groups.set(key, g);
  }
  const rows = [...groups.values()]
    .sort((a, b) => b.count - a.count)
    .map((g) => ({
      sender: short(g.sender, 80),
      messagesInSample: g.count,
      unread: g.unread,
      starred: g.starred,
      exampleSubjects: g.subjects,
      exampleMessageId: g.exampleMessageId,
      unsubscribe: g.unsub
        ? [g.unsub.mailto && `mailto → ${g.unsub.mailto.to}`, g.unsub.https && `${g.unsub.oneClickAdvertised ? "one-click POST" : "web link (not usable by the assistant)"} → ${g.unsub.https.host}`].filter(Boolean)
        : "no List-Unsubscribe header",
    }));
  return { account, query, sampled: metas.length, note: "Based on the newest messages that match, not the whole mailbox. Senders are grouped by mailing list where the mail names one.", senders: rows };
}

function isPrivateAddress(ip: string): boolean {
  if (ip.includes(":")) {
    const v = ip.toLowerCase();
    return v === "::1" || v === "::" || v.startsWith("fe80") || v.startsWith("fc") || v.startsWith("fd") || v.startsWith("::ffff:");
  }
  const [a, b] = ip.split(".").map(Number);
  return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
}

async function assertPublicHost(host: string) {
  if (host === "localhost" || host.endsWith(".local") || host.endsWith(".internal")) throw new Error(`Refusing to call ${host}.`);
  if (isIP(host)) {
    if (isPrivateAddress(host)) throw new Error(`Refusing to call the address ${host}.`);
    return;
  }
  const addrs = await lookup(host, { all: true });
  if (!addrs.length || addrs.some((a) => isPrivateAddress(a.address))) throw new Error(`Refusing to call ${host}: it does not resolve to a public address.`);
}

/** What mail_unsubscribe would do for this message, without doing it. */
export async function unsubscribeOptions(o: { account?: string; messageId: string }) {
  const account = resolveAccount(o.account);
  const m = await metadata(account, o.messageId);
  if (!m.listUnsubscribe) return { account, messageId: o.messageId, sender: m.from, subject: short(m.subject), unsubscribe: "This message has no List-Unsubscribe header: the assistant can't unsubscribe from it. The user can use the unsubscribe link in the mail itself, or a filter can keep it out of the inbox." };
  const u = parseUnsub(m);
  const method = u.mailto ? "mailto" : u.https && u.oneClickAdvertised ? "one-click" : undefined;
  const dkim = /dkim=pass/i.test(m.authenticationResults ?? "");
  return {
    account,
    messageId: o.messageId,
    sender: m.from,
    subject: short(m.subject),
    willDo:
      method === "mailto"
        ? `send a short unsubscribe e-mail from ${account} to ${u.mailto!.to}${u.mailto!.subject ? ` (subject: "${u.mailto!.subject}")` : ""}`
        : method === "one-click"
          ? `send one HTTPS POST (RFC 8058 one-click) to ${u.https!.host}; redirects are not followed`
          : null,
    ...(u.mailto && u.https && u.oneClickAdvertised ? { alsoOffered: `one-click POST to ${u.https.host} (mailto is preferred)` } : {}),
    ...(method ? {} : { cannotDo: u.https ? `Only a plain web link to ${u.https.host} is offered (no one-click): the assistant never opens such links. The user can open the unsubscribe link in the mail themselves.` : "No usable method in the header." }),
    senderAuthenticated: dkim ? "DKIM passed" : "no DKIM pass seen in the headers: be careful, this could be a forged mail",
    next: method ? "Show the user sender and what it will do; after their yes call mail_unsubscribe with account and messageId." : undefined,
  };
}

export async function unsubscribe(o: { account?: string; messageId: string }) {
  const account = resolveAccount(o.account);
  const m = await metadata(account, o.messageId);
  const u = parseUnsub(m);
  if (u.mailto) {
    const res = await call("gmail", "send_message", { to: [u.mailto.to], subject: u.mailto.subject || "unsubscribe", body: u.mailto.body || "unsubscribe" }, account);
    return { status: "unsubscribe e-mail sent", method: "mailto", account, sender: m.from, to: u.mailto.to, sentMessageId: res?.id, note: "The sender processes this on its side; mail may still arrive for a few days. Check later, and keep it out of the inbox with a filter if it persists." };
  }
  if (u.https && u.oneClickAdvertised) {
    await assertPublicHost(u.https.host);
    const r = await fetch(u.https.url, {
      method: "POST",
      redirect: "manual",
      headers: { "content-type": "application/x-www-form-urlencoded", "user-agent": "admin-assistant" },
      body: "List-Unsubscribe=One-Click",
      signal: AbortSignal.timeout(15_000),
    });
    const base = { account, sender: m.from, method: "one-click", host: u.https.host, httpStatus: r.status };
    if (r.status >= 200 && r.status < 300) return { status: "unsubscribed (the sender accepted the request)", ...base, note: "Mail may still arrive for a few days." };
    if (r.status >= 300 && r.status < 400) throw new Error(`${u.https.host} answered with a redirect (HTTP ${r.status}); redirects are not followed. The user can unsubscribe from the link in the mail.`);
    throw new Error(`${u.https.host} refused the request (HTTP ${r.status}). Nothing else was tried.`);
  }
  throw new Error("This message offers no unsubscribe the assistant may use (needs a mailto address or an HTTPS one-click). The user can use the link in the mail.");
}

// ---------------------------------------------------------------- filters

export async function filtersList(account?: string) {
  const acc = resolveAccount(account);
  const [f, labels] = await Promise.all([call("gmail", "list_filters", { pageSize: 50 }, acc), labelsOf(acc)]);
  const name = (id: string) => labels.find((l) => l.labelId === id)?.name ?? id;
  const filters = (f?.filters ?? []).map((x: any) => ({
    id: x.id,
    criteria: x.criteria,
    does: [...(x.action?.addLabelIds ?? []).map((l: string) => `add ${name(l)}`), ...(x.action?.removeLabelIds ?? []).map((l: string) => `remove ${name(l)}`)],
  }));
  return {
    account: acc,
    filters,
    ...(f?.nextPageToken ? { more: "There are more filters than shown." } : {}),
    userLabels: labels.filter((l) => l.labelType !== "SYSTEM").map((l) => l.name),
    note: "Filters that add TRASH move new mail to the Trash (Gmail empties it after 30 days). The assistant never creates such filters.",
  };
}

export type FilterInput = {
  account?: string;
  from?: string;
  to?: string;
  subject?: string;
  query?: string;
  skipInbox?: boolean;
  markRead?: boolean;
  label?: string;
};

export async function filterCreate(o: FilterInput) {
  const account = resolveAccount(o.account);
  const criteria: Record<string, unknown> = {};
  for (const k of ["from", "to", "subject", "query"] as const) if (o[k]?.trim()) criteria[k] = o[k]!.trim();
  if (!Object.keys(criteria).length) throw new Error("A filter needs at least one of from, to, subject, query.");
  if (!o.skipInbox && !o.markRead && !o.label) throw new Error("A filter needs an action: skipInbox, markRead and/or label.");
  const existing = await call("gmail", "list_filters", { pageSize: 50 }, account);
  const dup = (existing?.filters ?? []).find((f: any) => JSON.stringify(f.criteria) === JSON.stringify(criteria));
  const addLabelIds: string[] = [];
  const removeLabelIds: string[] = [];
  if (o.label) addLabelIds.push((await labelId(account, o.label, true))!);
  if (o.skipInbox) removeLabelIds.push("INBOX");
  if (o.markRead) removeLabelIds.push("UNREAD");
  const res = await call("gmail", "create_filter", { criteria, action: { ...(addLabelIds.length ? { addLabelIds } : {}), ...(removeLabelIds.length ? { removeLabelIds } : {}) } }, account);
  return {
    status: "filter created",
    account,
    id: res?.id,
    criteria,
    action: { skipInbox: !!o.skipInbox, markRead: !!o.markRead, label: o.label },
    note: "Filters apply to mail that arrives from now on. For mail already in the inbox use mail_cleanup_preview / mail_cleanup_apply.",
    ...(dup ? { warning: `A filter with the same criteria already existed (id ${dup.id}): Gmail now has two. Ask the user to delete one in Gmail's settings if they overlap.` } : {}),
  };
}
