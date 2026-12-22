// Google sign-in for admin-assistant: the loopback flow for desktop apps, with
// PKCE. startSignIn() opens a one-time local web server, returns the link to
// Google's consent page, and saves the account's sign-in to
// ~/.admin-assistant/google/accounts/<address>.json (mode 600) when Google
// redirects back. Signing in with another account adds it.
//
// Asks for calendar events (read and add) and full Gmail and Drive access: the assistant must be able to
// move and rename existing files (for example scans), which the narrower
// "drive.file" scope does not allow, and every Gmail scope that reads mail is
// "restricted" anyway.

import { createServer, type Server } from "node:http";
import { randomBytes, createHash } from "node:crypto";
import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { ACCOUNTS_DIR, accountFile, listAccounts, setMainAccount } from "./store.ts";
import { oauthClient } from "./google.ts";

export const SCOPES = [
  "https://mail.google.com/", // read, send, label; needed for some MCP tools
  "https://www.googleapis.com/auth/drive",
  "https://www.googleapis.com/auth/calendar.events", // calendar_list_events, calendar_create_event
  "https://www.googleapis.com/auth/gmail.settings.basic", // mail_filter_create (Gmail filters)
  "openid",
  "email",
];

const WAIT_MS = 10 * 60_000;

export type SignInResult = { ok: true; email: string | null; scopes: string } | { ok: false; error: string };

let pending: { server: Server; url: string; done: Promise<SignInResult> } | null = null;

/** The last finished sign-in, so a repeated call reports it instead of starting over. */
export let lastSignIn: { at: number; result: SignInResult } | null = null;

/**
 * Start a sign-in, or return the one already waiting (fresh: false).
 * `done` resolves when the user finished in the browser.
 */
export async function startSignIn(): Promise<{ url: string; done: Promise<SignInResult>; fresh: boolean }> {
  if (pending) return { ...pending, fresh: false };
  const { client_id, client_secret } = oauthClient();
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const state = randomBytes(16).toString("hex");
  let redirectUri = "";
  let finish!: (r: SignInResult) => void;
  const done = new Promise<SignInResult>((resolve) => (finish = resolve));

  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    if (url.pathname !== "/callback") return void res.writeHead(404).end();
    if (url.searchParams.get("state") !== state) return void res.writeHead(400).end("State mismatch.");
    const code = url.searchParams.get("code");
    if (!code) {
      const error = url.searchParams.get("error") ?? "no code";
      res.writeHead(400).end(`Sign-in failed: ${error}. You can close this window.`);
      return finish({ ok: false, error });
    }
    try {
      const r = await fetch("https://oauth2.googleapis.com/token", {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          code,
          client_id,
          client_secret,
          code_verifier: verifier,
          grant_type: "authorization_code",
          redirect_uri: redirectUri,
        }),
      });
      const tok = (await r.json()) as Record<string, any>;
      if (!r.ok) throw new Error(tok.error_description ?? tok.error ?? String(r.status));
      const email: string | null = tok.id_token
        ? JSON.parse(Buffer.from(String(tok.id_token).split(".")[1], "base64url").toString()).email
        : null;
      if (!email) throw new Error("Google didn't say which account signed in.");
      // Adds the account, or renews its sign-in; other accounts stay signed in.
      // The first account becomes the main account.
      const first = listAccounts().length === 0;
      mkdirSync(ACCOUNTS_DIR, { recursive: true, mode: 0o700 });
      const file = accountFile(email);
      writeFileSync(
        file,
        JSON.stringify(
          {
            email,
            scope: tok.scope,
            access_token: tok.access_token,
            refresh_token: tok.refresh_token,
            expiry: new Date(Date.now() + tok.expires_in * 1000).toISOString(),
          },
          null,
          2,
        ),
      );
      chmodSync(file, 0o600);
      if (first) setMainAccount(email);
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end("<h2>admin-assistant is signed in.</h2><p>You can close this window and go back to Claude.</p>");
      finish({ ok: true, email, scopes: tok.scope });
    } catch (err) {
      res.writeHead(500).end("Sign-in failed. Go back to Claude for details.");
      finish({ ok: false, error: (err as Error).message });
    }
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as { port: number }).port;
  redirectUri = `http://127.0.0.1:${port}/callback`;
  const auth = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  auth.search = new URLSearchParams({
    client_id,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: SCOPES.join(" "),
    access_type: "offline",
    prompt: "consent",
    code_challenge: challenge,
    code_challenge_method: "S256",
    state,
  }).toString();

  const timer = setTimeout(() => finish({ ok: false, error: "timed out after 10 minutes" }), WAIT_MS);
  const entry = { server, url: auth.toString(), done };
  pending = entry;
  done.then((result) => (lastSignIn = { at: Date.now(), result }));
  done.finally(() => {
    clearTimeout(timer);
    setTimeout(() => server.close(), 500);
    if (pending === entry) pending = null;
  });
  return { ...entry, fresh: true };
}
