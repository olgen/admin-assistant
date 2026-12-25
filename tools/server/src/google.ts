// Talk to Google's hosted Workspace MCP servers (Gmail, Drive, Calendar) with
// the user's own OAuth token. Google requires AI agents to go through these
// servers rather than the plain REST APIs.
//
// The token comes from the google_sign_in tool (login.ts) and is refreshed here when it
// expires. Large payloads (attachments, uploads) go over HTTP directly, so
// files never pass through the model.

import type { ElicitRequestFormParams, ElicitResult } from "@modelcontextprotocol/sdk/types.js";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { OAUTH_CLIENT_FILE, accountFile, listAccounts, mainAccount, resolveAccount } from "./store.ts";
import { SHARED_OAUTH_CLIENT } from "./oauth-client.ts";
import { withRetry } from "./retry.ts";

/** The OAuth client: the user's own if they set one up, else the shared one. */
export function oauthClient(): { client_id: string; client_secret: string; own: boolean } {
  if (existsSync(OAUTH_CLIENT_FILE)) {
    const { client_id, client_secret } = JSON.parse(readFileSync(OAUTH_CLIENT_FILE, "utf8")).installed;
    return { client_id, client_secret, own: true };
  }
  return { ...SHARED_OAUTH_CLIENT, own: false };
}

export type Service = "gmail" | "drive" | "calendar";

type Token = {
  email?: string;
  scope?: string;
  access_token: string;
  refresh_token?: string;
  expiry: string;
};

export class GoogleError extends Error {}

export type AccountStatus = { email: string; main: boolean; scopes?: string[]; expiry?: string };

/** Sign-in state: the main account (`email`) and all accounts. */
export function googleStatus(): { signedIn: boolean; email?: string; accounts: AccountStatus[] } {
  const main = mainAccount();
  const accounts = listAccounts().map((email) => {
    const t = readToken(email);
    return { email, main: email === main, scopes: t.scope?.split(" "), expiry: t.expiry };
  });
  return { signedIn: accounts.length > 0, email: main, accounts };
}

function readToken(email: string): Token {
  return JSON.parse(readFileSync(accountFile(email), "utf8"));
}

const refreshing = new Map<string, Promise<Token>>();

async function refresh(email: string, token: Token): Promise<Token> {
  if (!token.refresh_token) throw new GoogleError(`The Google sign-in of ${email} has no refresh token. Sign in again with google_sign_in.`);
  const { client_id, client_secret } = oauthClient();
  const form = new URLSearchParams({ client_id, client_secret, refresh_token: token.refresh_token, grant_type: "refresh_token" });
  const r = await withRetry(
    () => fetch("https://oauth2.googleapis.com/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: form }),
    { repeatable: true },
  );
  const body = (await r.json()) as { access_token?: string; expires_in?: number; error?: string; error_description?: string };
  if (!r.ok || !body.access_token) {
    const hint =
      body.error === "invalid_grant"
        ? ` The sign-in of ${email} has expired or was revoked. Sign in again with the google_sign_in tool (restart: true) and choose that account.`
        : "";
    throw new GoogleError(`Refreshing the Google sign-in of ${email} failed: ${body.error ?? r.status}.${hint}`);
  }
  const next: Token = { ...token, access_token: body.access_token, expiry: new Date(Date.now() + (body.expires_in ?? 3600) * 1000).toISOString() };
  writeFileSync(accountFile(email), JSON.stringify(next, null, 2), { mode: 0o600 });
  return next;
}

/** An access token for `account` (an address; default: the main account). */
async function accessToken(account: string | undefined, force = false): Promise<string> {
  const email = resolveAccount(account);
  const t = readToken(email);
  if (!force && new Date(t.expiry).getTime() - Date.now() > 60_000) return t.access_token;
  if (!refreshing.has(email)) refreshing.set(email, refresh(email, t).finally(() => refreshing.delete(email)));
  return (await refreshing.get(email)!).access_token;
}

// Google's servers are stateless and speak a newer MCP revision than the SDK's
// client, so we call them with plain JSON-RPC over HTTPS. In that revision a
// server that needs the user's confirmation (e.g. before trashing a file)
// answers "input required" with an elicitation; we ask the user through the app
// and repeat the call with the answer.
const PROTOCOL_VERSION = "2026-07-28";

type ElicitHandler = (params: ElicitRequestFormParams) => Promise<ElicitResult>;
let elicitHandler: ElicitHandler | null = null;
let canElicit: () => boolean = () => false;
/** How to ask the user (through the app), and whether the app can show such a question. */
export function setElicitHandler(fn: ElicitHandler, supported: () => boolean = () => true) {
  elicitHandler = fn;
  canElicit = supported;
}

/** Whether Google left content out because it wants the user's approval first. */
function withheldForApproval(res: any): boolean {
  const counts = [res?.omittedContent, res?.structuredContent?.omittedContent]
    .flatMap((o) => o?.omittedReasonCounts ?? []);
  return counts.some((c: any) => c?.reason === "DATA_PROTECTION_POLICY");
}

async function ask(params: ElicitRequestFormParams): Promise<ElicitResult> {
  if (!elicitHandler) return { action: "decline" };
  try {
    return await elicitHandler(params);
  } catch (err) {
    throw new GoogleError(
      `Google asked for the user's confirmation ("${params.message}"), but this app can't show that question (${(err as Error).message}). ` +
        "Ask the user to do this step in Google Drive or Gmail directly.",
    );
  }
}

let rpcId = 0;

/** Google's tools that only read, by their names. */
const READS = /^(get|list|search|read|download)_/;

async function rpc(service: Service, tool: string, params: Record<string, unknown>, withElicitation: boolean, account?: string): Promise<any> {
  const meta = {
    "io.modelcontextprotocol/protocolVersion": PROTOCOL_VERSION,
    "io.modelcontextprotocol/clientCapabilities": withElicitation ? { elicitation: { form: {} } } : {},
  };
  const body = JSON.stringify({ jsonrpc: "2.0", id: ++rpcId, method: "tools/call", params: { name: tool, ...params, _meta: meta } });
  const send = (token: string) =>
    withRetry(
      () =>
        fetch(`https://${service}mcp.googleapis.com/mcp/v1`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
            "content-type": "application/json",
            accept: "application/json, text/event-stream",
            "mcp-protocol-version": PROTOCOL_VERSION,
            "mcp-method": "tools/call",
            "mcp-name": tool,
          },
          body,
        }),
      { repeatable: READS.test(tool) },
    );
  let r = await send(await accessToken(account));
  if (r.status === 401) r = await send(await accessToken(account, true));
  const raw = await r.text();
  // Answers come as JSON, or as a server-sent-events stream with JSON in its data lines.
  const jsonText = raw.trimStart().startsWith("{")
    ? raw
    : raw.split("\n").filter((l) => l.startsWith("data:")).map((l) => l.slice(5)).pop() ?? raw;
  let msg: any;
  try {
    msg = JSON.parse(jsonText);
  } catch {
    throw new GoogleError(`Google ${service}.${tool}: unexpected answer (HTTP ${r.status}): ${raw.slice(0, 300)}`);
  }
  return msg;
}

const needsElicitation = (msg: any) => msg?.error?.data?.requiredCapabilities?.elicitation !== undefined;

/** GET with the account's token; signs in afresh once if Google no longer takes it. */
async function get(url: string, account?: string): Promise<Response> {
  const send = (token: string) => withRetry(() => fetch(url, { headers: { Authorization: `Bearer ${token}` } }), { repeatable: true });
  const r = await send(await accessToken(account));
  return r.status === 401 ? send(await accessToken(account, true)) : r;
}

/**
 * Download one Gmail attachment. Google's Gmail MCP server lists attachment ids
 * but has no download tool, so this one call uses the Gmail API directly with
 * the same token. Returns the raw bytes.
 */
export async function gmailAttachment(messageId: string, attachmentId: string, account?: string): Promise<Buffer> {
  const url = `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(messageId)}/attachments/${encodeURIComponent(attachmentId)}`;
  const r = await get(url, account);
  if (!r.ok) throw new GoogleError(`Downloading the attachment failed: HTTP ${r.status} ${(await r.text()).slice(0, 200)}`);
  const body = (await r.json()) as { data: string };
  return Buffer.from(body.data, "base64url");
}

/**
 * Call the Gmail REST API (path after /gmail/v1/users/me/) with the account's token.
 * Used where Google's Gmail MCP server has no tool: bulk changes by message id and
 * reading message headers (List-Unsubscribe). Returns the parsed JSON ({} for an empty answer).
 */
export async function gmailApi<T = any>(path: string, init: { method?: string; body?: unknown } = {}, account?: string): Promise<T> {
  const url = `https://gmail.googleapis.com/gmail/v1/users/me/${path}`;
  // Setting the same labels on the same mail again changes nothing.
  const repeatable = (init.method ?? "GET") === "GET" || path === "messages/batchModify";
  const send = (token: string) =>
    withRetry(
      () =>
        fetch(url, {
          method: init.method ?? "GET",
          headers: { Authorization: `Bearer ${token}`, ...(init.body !== undefined ? { "content-type": "application/json" } : {}) },
          body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
        }),
      { repeatable },
    );
  let r = await send(await accessToken(account));
  if (r.status === 401) r = await send(await accessToken(account, true));
  const raw = await r.text();
  if (!r.ok) throw new GoogleError(`Gmail API ${init.method ?? "GET"} ${path.split("?")[0]} failed: HTTP ${r.status} ${raw.slice(0, 300)}`);
  return (raw ? JSON.parse(raw) : {}) as T;
}

/**
 * Download a Drive file's bytes with the Drive API. Only used for files over the
 * Drive MCP server's 10 MB download limit; Google's error message for that limit
 * points here.
 */
export async function driveMedia(fileId: string): Promise<Buffer> {
  const url = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`;
  const r = await get(url);
  if (!r.ok) throw new GoogleError(`Downloading the Drive file failed: HTTP ${r.status} ${(await r.text()).slice(0, 200)}`);
  return Buffer.from(await r.arrayBuffer());
}

/**
 * Call a Google MCP tool and return its parsed JSON result. `account` picks the
 * Google account (an address); default: the main account.
 */
export async function call<T = any>(service: Service, tool: string, args: Record<string, unknown>, account?: string): Promise<T> {
  // Only offer confirmations when Google insists, so actions it allows anyway
  // don't get an extra question.
  let msg = await rpc(service, tool, { arguments: args }, false, account);
  // Google also leaves content out silently (DATA_PROTECTION_POLICY), e.g. mail
  // from outside senders in a Workspace account, when the caller can't show its
  // approval question. Ask again, saying we can: Google then asks the user
  // (allow once / always allow this tool / don't allow) and returns the content.
  if (needsElicitation(msg) || (withheldForApproval(msg?.result) && canElicit()))
    msg = await rpc(service, tool, { arguments: args }, true, account);

  for (let round = 0; round < 3 && msg?.result?.inputRequests; round++) {
    const inputResponses: Record<string, ElicitResult> = {};
    for (const [key, req] of Object.entries<any>(msg.result.inputRequests)) {
      if (req.method !== "elicitation/create") throw new GoogleError(`Google ${service}.${tool} asked for unsupported input: ${req.method}`);
      inputResponses[key] = await ask(req.params);
    }
    msg = await rpc(service, tool, { arguments: args, inputResponses, requestState: msg.result.requestState }, true, account);
  }

  if (msg?.error) throw new GoogleError(`Google ${service}.${tool} failed: ${msg.error.message ?? JSON.stringify(msg.error)}`.slice(0, 600));
  const res = msg?.result ?? {};
  if (res.inputRequests) throw new GoogleError(`Google ${service}.${tool} kept asking for confirmation; stopped.`);
  if (res.structuredContent && !res.isError) return res.structuredContent as T;
  const text = ((res.content ?? []) as Array<{ type: string; text?: string }>).map((c) => c.text ?? "").join("\n");
  if (res.isError) throw new GoogleError(`Google ${service}.${tool} failed: ${text.slice(0, 500)}`);
  try {
    return JSON.parse(text) as T;
  } catch {
    return text as T;
  }
}
