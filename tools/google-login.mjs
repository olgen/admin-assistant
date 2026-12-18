#!/usr/bin/env node
// Sign in to Google for admin-assistant and store the token locally.
//
// Uses the OAuth client the user created (see docs/setup-google.md) and the
// loopback redirect flow for desktop apps. Asks for full Gmail, Drive and
// Calendar access: the assistant must be able to move and rename existing
// files (for example scans), which the narrower "drive.file" scope does not
// allow.
//
// Usage: node tools/google-login.mjs [path/to/oauth-client.json]
// Token is written to ~/.admin-assistant/google/token.json (mode 600).

import { createServer } from "node:http";
import { randomBytes, createHash } from "node:crypto";
import { readFileSync, writeFileSync, mkdirSync, chmodSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const DIR = join(homedir(), ".admin-assistant", "google");
const clientFile = process.argv[2] ?? join(DIR, "oauth-client.json");
const { client_id, client_secret } = JSON.parse(readFileSync(clientFile, "utf8")).installed;

const SCOPES = [
  "https://mail.google.com/", // read, send, label; needed for some MCP tools
  "https://www.googleapis.com/auth/drive",
  "https://www.googleapis.com/auth/calendar",
  "openid",
  "email",
];

const verifier = randomBytes(32).toString("base64url");
const challenge = createHash("sha256").update(verifier).digest("base64url");
const state = randomBytes(16).toString("hex");

const server = createServer(async (req, res) => {
  const url = new URL(req.url, "http://127.0.0.1");
  if (url.pathname !== "/callback") return res.writeHead(404).end();
  if (url.searchParams.get("state") !== state) return res.writeHead(400).end("State mismatch.");
  const code = url.searchParams.get("code");
  if (!code) {
    res.writeHead(400).end(`Sign-in failed: ${url.searchParams.get("error") ?? "no code"}`);
    return finish(1);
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
    const tok = await r.json();
    if (!r.ok) throw new Error(JSON.stringify(tok));
    const email = tok.id_token
      ? JSON.parse(Buffer.from(tok.id_token.split(".")[1], "base64url").toString()).email
      : null;
    mkdirSync(DIR, { recursive: true, mode: 0o700 });
    const out = join(DIR, "token.json");
    writeFileSync(
      out,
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
    chmodSync(out, 0o600);
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end("<h2>admin-assistant is signed in.</h2><p>You can close this window.</p>");
    console.log(`\nSigned in as ${email}. Token saved to ${out}`);
    console.log(`Granted scopes: ${tok.scope}`);
    finish(0);
  } catch (err) {
    res.writeHead(500).end("Sign-in failed, see the terminal.");
    console.error("Token exchange failed:", err.message);
    finish(1);
  }
});

let redirectUri;
function finish(code) {
  setTimeout(() => {
    server.close();
    process.exit(code);
  }, 200);
}

server.listen(0, "127.0.0.1", () => {
  redirectUri = `http://127.0.0.1:${server.address().port}/callback`;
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
  console.log("Open this link in the browser where the right Google account is signed in:\n");
  console.log(auth.toString());
  console.log("\nWaiting for you to approve…");
});
