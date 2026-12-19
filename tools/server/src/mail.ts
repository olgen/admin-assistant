// Gmail side of the assistant: search, read, save attachments, draft, send.
// Attachments go from disk to Google (and back) inside this server, so files
// never pass through the model and size limits of the command line don't apply.

import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, extname, join } from "node:path";
import { call, gmailAttachment } from "./google.ts";
import { mimeFor } from "./drive.ts";
import { FILES_DIR } from "./store.ts";

const MAX_ATTACH_TOTAL = 24 * 1024 * 1024;

type Attachment = { filename: string; mimeType: string; id: string; partId?: string };

function shortAttachments(atts: Attachment[] | undefined) {
  return (atts ?? []).map((a, i) => ({ index: i + 1, filename: a.filename, mimeType: a.mimeType }));
}

export async function mailSearch(query: string, pageSize = 20, pageToken?: string) {
  const res = await call("gmail", "search_threads", { query, pageSize, ...(pageToken ? { pageToken } : {}) });
  const threads = (res?.threads ?? []).map((t: any) => {
    const last = t.messages?.[t.messages.length - 1] ?? {};
    return {
      threadId: t.id,
      subject: t.subject ?? last.subject,
      from: last.sender,
      date: last.date,
      messages: t.messageCount,
      snippet: t.snippet ?? last.snippet,
      labels: last.labelIds,
    };
  });
  const omitted = omittedNote(res);
  return { threads, nextPageToken: res?.nextPageToken, estimate: res?.resultCountEstimate, ...(omitted ? { omitted } : {}) };
}

/** Google leaves out content its policies protect (e.g. a Workspace admin's data protection rules) and says why. */
function omittedNote(res: any): string | undefined {
  const counts: Array<{ omittedCount?: number; reason?: string }> = res?.omittedContent?.omittedReasonCounts ?? [];
  if (!counts.length) return undefined;
  const list = counts.map((c) => `${c.omittedCount ?? "?"} × ${c.reason ?? "unknown"}`).join(", ");
  const policy = counts.some((c) => c.reason === "DATA_PROTECTION_POLICY")
    ? " DATA_PROTECTION_POLICY means a Google Workspace admin's data protection settings keep this account's mail from this app; only that admin can change it. Personal Gmail accounts don't have this."
    : "";
  return `Google left out results: ${list}.${policy}`;
}

export async function mailReadThread(threadId: string, maxBodyChars = 6000) {
  const res = await call("gmail", "get_thread", { threadId });
  const messages = await Promise.all(
    (res?.messages ?? []).map(async (m: any) => {
      // get_thread doesn't always include attachment metadata; get_message does.
      const full = m.attachments ? m : await call("gmail", "get_message", { messageId: m.id }).catch(() => m);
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
  return { threadId, viewUrl: res?.viewUrl, messages };
}

function safeName(name: string) {
  return name.replace(/[/\\:\u0000-\u001f]/g, "-").slice(0, 150) || "attachment";
}

/** Save attachments of one message to the local files folder. */
export async function mailSaveAttachments(messageId: string, which?: Array<number | string>) {
  const msg = await call("gmail", "get_message", { messageId });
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
    const bytes = await gmailAttachment(messageId, a.id);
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
};

export async function mailCreateDraft(d: DraftInput) {
  let total = 0;
  const attachments = (d.attachments ?? []).map((p) => {
    if (!existsSync(p)) throw new Error(`Attachment not found: ${p}`);
    total += statSync(p).size;
    return { filename: basename(p), mimeType: mimeFor(p), content: readFileSync(p).toString("base64") };
  });
  if (total > MAX_ATTACH_TOTAL) throw new Error("Attachments exceed Gmail's 25 MB limit; share large files as a Drive link instead.");
  const res = await call("gmail", "create_draft", {
    to: d.to,
    ...(d.cc?.length ? { cc: d.cc } : {}),
    ...(d.bcc?.length ? { bcc: d.bcc } : {}),
    subject: d.subject,
    body: d.body,
    ...(attachments.length ? { attachments } : {}),
    ...(d.replyToMessageId ? { replyToMessageId: d.replyToMessageId } : {}),
  });
  return {
    draftId: res.id,
    threadId: res.threadId,
    viewUrl: res.viewUrl,
    to: d.to,
    cc: d.cc,
    subject: d.subject,
    attachments: (d.attachments ?? []).map((p) => basename(p)),
  };
}

/** Recipients and subject of a draft, for the log. (Google's draft lookup doesn't list attachments.) */
export async function mailDraftSummary(draftId: string) {
  const res = await call("gmail", "get_draft", { draftId });
  const m = res?.message ?? res ?? {};
  return {
    to: m.toRecipients,
    cc: m.ccRecipients,
    bcc: m.bccRecipients,
    subject: m.subject,
  };
}

/** Send a draft, then read back the sent message to report what actually went out. */
export async function mailSendDraft(draftId: string) {
  const res = await call("gmail", "send_message", { draftId });
  const sent = await call("gmail", "get_message", { messageId: res.id }).catch(() => null);
  return {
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
