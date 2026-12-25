// Gmail side of the assistant: search, read, save attachments, draft, send.
// Attachments go from disk to Google (and back) inside this server, so files
// never pass through the model and size limits of the command line don't apply.

import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, extname, join } from "node:path";
import { call, gmailAttachment } from "./google.ts";
import { draftDifferences, type ShownMail } from "./draft-check.ts";
import { connectorAccounts, viaConnector } from "./places.ts";
import { LOG_FILE, listAccounts, resolveAccount } from "./store.ts";
import { mimeFor } from "./drive.ts";
import { FILES_DIR } from "./store.ts";

const MAX_ATTACH_TOTAL = 24 * 1024 * 1024;

type Attachment = { filename: string; mimeType: string; id: string; partId?: string };

function shortAttachments(atts: Attachment[] | undefined) {
  return (atts ?? []).map((a, i) => ({ index: i + 1, filename: a.filename, mimeType: a.mimeType }));
}

type ThreadSummary = {
  account: string;
  threadId: string;
  subject?: string;
  from?: string;
  date?: string;
  messages?: number;
  snippet?: string;
  labels?: string[];
};

async function searchOne(account: string, query: string, pageSize: number, pageToken?: string) {
  const res = await call("gmail", "search_threads", { query, pageSize, ...(pageToken ? { pageToken } : {}) }, account);
  const threads: ThreadSummary[] = (res?.threads ?? []).map((t: any) => {
    const last = t.messages?.[t.messages.length - 1] ?? {};
    return {
      account,
      threadId: t.id,
      subject: t.subject ?? last.subject,
      from: last.sender,
      date: last.date,
      messages: t.messageCount,
      snippet: t.snippet ?? last.snippet,
      labels: last.labelIds,
    };
  });
  return { threads, nextPageToken: res?.nextPageToken as string | undefined, estimate: res?.resultCountEstimate, omitted: omittedNote(res) };
}

/**
 * Search one account (`account`), or all signed-in accounts and merge the hits,
 * newest first. Each hit names its account: read and reply with that account.
 */
export async function mailSearch(query: string, pageSize = 20, pageToken?: string, account?: string) {
  // One route per mailbox: what the user reads through Claude's connector is not searched twice.
  const elsewhere = account ? [] : connectorAccounts();
  const accounts = account ? [resolveAccount(account)] : listAccounts().filter((a) => !viaConnector(a));
  if (!accounts.length && !elsewhere.length) resolveAccount(); // throws "not signed in"
  if (pageToken && accounts.length > 1) throw new Error("A pageToken belongs to one account: pass that account too (each account's nextPageToken is in perAccount).");
  const results = await Promise.all(
    accounts.map((a) =>
      searchOne(a, query, pageSize, pageToken).then(
        (r) => ({ account: a, ...r, error: undefined as string | undefined }),
        (err) => ({ account: a, threads: [] as ThreadSummary[], nextPageToken: undefined, estimate: undefined, omitted: undefined, error: (err as Error).message }),
      ),
    ),
  );
  const time = (d?: string) => (d ? Date.parse(d) || 0 : 0);
  const threads = results.flatMap((r) => r.threads).sort((a, b) => time(b.date) - time(a.date));
  const perAccount = results.map((r) => ({
    account: r.account,
    found: r.threads.length,
    ...(r.estimate !== undefined ? { estimate: r.estimate } : {}),
    ...(r.nextPageToken ? { nextPageToken: r.nextPageToken } : {}),
    ...(r.omitted ? { omitted: r.omitted } : {}),
    ...(r.error ? { error: r.error } : {}),
  }));
  const omitted = results.filter((r) => r.omitted).map((r) => `${r.account}: ${r.omitted}`).join(" ");
  return { threads, perAccount, ...(omitted ? { omitted } : {}), ...(elsewhere.length ? { alsoSearch: { accounts: elsewhere, with: "Claude's Gmail connector (search_threads)" } } : {}) };
}

/** Google leaves out content its policies protect (e.g. a Workspace admin's data protection rules) and says why. */
function omittedNote(res: any): string | undefined {
  const counts: Array<{ omittedCount?: number; reason?: string }> = res?.omittedContent?.omittedReasonCounts ?? [];
  if (!counts.length) return undefined;
  const list = counts.map((c) => `${c.omittedCount ?? "?"} × ${c.reason ?? "unknown"}`).join(", ");
  const policy = counts.some((c) => c.reason === "DATA_PROTECTION_POLICY")
    ? " DATA_PROTECTION_POLICY: Google wants the user's approval before this app reads that mail (in Workspace accounts, usually mail from outside senders). " +
      "If the user just declined Google's question, that's why; otherwise this app (e.g. Cowork) can't show Google's question: use Claude Code, " +
      "or a Workspace admin can allow it under AI and agents > Agent access controls."
    : "";
  return `Google left out results: ${list}.${policy}`;
}

export async function mailReadThread(threadId: string, account?: string, maxBodyChars = 6000) {
  account = resolveAccount(account);
  const res = await call("gmail", "get_thread", { threadId }, account);
  const messages = await Promise.all(
    (res?.messages ?? []).map(async (m: any) => {
      // get_thread doesn't always include attachment metadata; get_message does.
      const full = m.attachments ? m : await call("gmail", "get_message", { messageId: m.id }, account).catch(() => m);
      const body = String(full.plaintextBody ?? m.plaintextBody ?? m.snippet ?? "");
      return {
        messageId: m.id,
        from: m.sender,
        to: m.toRecipients,
        cc: m.ccRecipients,
        date: m.date,
        subject: m.subject ?? full.subject,
        body: body.length > maxBodyChars ? body.slice(0, maxBodyChars) + `\n[… ${body.length - maxBodyChars} more characters]` : body,
        attachments: shortAttachments(full.attachments),
      };
    }),
  );
  return { account, threadId, viewUrl: res?.viewUrl, messages };
}

function safeName(name: string) {
  return name.replace(/[/\\:\u0000-\u001f]/g, "-").slice(0, 150) || "attachment";
}

/** Save attachments of one message to the local files folder. */
export async function mailSaveAttachments(messageId: string, which?: Array<number | string>, account?: string) {
  account = resolveAccount(account);
  const msg = await call("gmail", "get_message", { messageId }, account);
  const atts: Attachment[] = msg?.attachments ?? [];
  if (!atts.length) throw new Error("This message has no attachments.");
  const picked = which?.length
    ? which.map((w) => {
        const a = typeof w === "number" ? atts[w - 1] : atts.find((x) => x.filename === w);
        if (!a) throw new Error(`No attachment ${JSON.stringify(w)}; the message has: ${atts.map((x, i) => `${i + 1}. ${x.filename}`).join(", ")}`);
        return a;
      })
    : atts;
  const day = String(msg.date ?? new Date().toISOString()).slice(0, 10);
  const dir = join(FILES_DIR, "mail", `${day}-${messageId.slice(-8)}`);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const saved = [];
  for (const a of picked) {
    const bytes = await gmailAttachment(messageId, a.id, account);
    let path = join(dir, safeName(a.filename));
    for (let n = 2; existsSync(path); n++) {
      const ext = extname(a.filename);
      path = join(dir, `${safeName(basename(a.filename, ext))} (${n})${ext}`);
    }
    writeFileSync(path, bytes, { mode: 0o600 });
    saved.push({ filename: a.filename, mimeType: a.mimeType, bytes: bytes.length, path });
  }
  return { messageId, subject: msg.subject, from: msg.sender, saved };
}

export type DraftInput = {
  to: string[];
  cc?: string[];
  bcc?: string[];
  subject: string;
  body: string;
  attachments?: string[];
  replyToMessageId?: string;
  /** Sending account (an address); default: the main account. */
  account?: string;
};

export async function mailCreateDraft(d: DraftInput) {
  let total = 0;
  const attachments = (d.attachments ?? []).map((p) => {
    if (!existsSync(p)) throw new Error(`Attachment not found: ${p}`);
    total += statSync(p).size;
    return { filename: basename(p), mimeType: mimeFor(p), content: readFileSync(p).toString("base64") };
  });
  if (total > MAX_ATTACH_TOTAL) throw new Error("Attachments exceed Gmail's 25 MB limit; share large files as a Drive link instead.");
  const account = resolveAccount(d.account);
  const res = await call("gmail", "create_draft", {
    to: d.to,
    ...(d.cc?.length ? { cc: d.cc } : {}),
    ...(d.bcc?.length ? { bcc: d.bcc } : {}),
    subject: d.subject,
    body: d.body,
    ...(attachments.length ? { attachments } : {}),
    ...(d.replyToMessageId ? { replyToMessageId: d.replyToMessageId } : {}),
  }, account);
  return {
    from: account,
    draftId: res.id,
    threadId: res.threadId,
    viewUrl: res.viewUrl,
    to: d.to,
    cc: d.cc,
    subject: d.subject,
    attachments: (d.attachments ?? []).map((p) => basename(p)),
  };
}

/** File names attached when this draft was created, from our log: Google's draft lookup doesn't list them. */
function loggedAttachments(draftId: string): string[] | undefined {
  if (!existsSync(LOG_FILE)) return undefined;
  for (const line of readFileSync(LOG_FILE, "utf8").split("\n").reverse()) {
    if (!line.includes(draftId)) continue;
    try {
      const e = JSON.parse(line);
      if (e.action === "mail_create_draft" && e.draftId === draftId) return e.attachments ?? [];
    } catch {}
  }
  return undefined;
}

/** Make sure the draft is the mail the user was shown; returns its recipients and subject for the log. */
export async function mailCheckDraft(draftId: string, shown: ShownMail, account?: string) {
  account = resolveAccount(account);
  const res = await call("gmail", "get_draft", { draftId }, account);
  const m = res?.message ?? res ?? {};
  const attachments = loggedAttachments(draftId);
  const differences = draftDifferences(shown, {
    to: m.toRecipients,
    cc: m.ccRecipients,
    bcc: m.bccRecipients,
    subject: m.subject,
    body: String(m.plaintextBody ?? ""),
    attachments,
  });
  if (differences.length)
    throw new Error(
      `Not sent: the draft is not the mail that was shown for approval.\n- ${differences.join("\n- ")}\n` +
        "If the draft is right (e.g. the user edited it in Gmail), show it to the user and call again with exactly that after their yes. If not, create a new draft.",
    );
  return { from: account, to: m.toRecipients, cc: m.ccRecipients, bcc: m.bccRecipients, subject: m.subject, ...(attachments ? {} : { attachmentsNotChecked: true }) };
}

/** Send a draft, then read back the sent message to report what actually went out. */
export async function mailSendDraft(draftId: string, account?: string) {
  account = resolveAccount(account);
  const res = await call("gmail", "send_message", { draftId }, account);
  const sent = await call("gmail", "get_message", { messageId: res.id }, account).catch(() => null);
  return {
    from: account,
    messageId: res.id,
    threadId: res.threadId,
    viewUrl: res.viewUrl,
    ...(sent
      ? {
          sentTo: sent.toRecipients,
          sentCc: sent.ccRecipients,
          sentAttachments: (sent.attachments ?? []).map((a: Attachment) => a.filename),
        }
      : {}),
  };
}
