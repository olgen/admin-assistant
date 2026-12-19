#!/usr/bin/env node
// Sign in to Google from a terminal (for development; users use the
// google_sign_in tool). Uses the shared client, or your own client in
// ~/.admin-assistant/google/oauth-client.json if it exists.
//
// Usage: node tools/google-login.ts

import { startSignIn } from "./server/src/login.ts";

const { url, done } = await startSignIn();
console.log("Open this link in the browser where the right Google account is signed in:\n");
console.log(url);
console.log("\nWaiting for you to approve…");
const r = await done;
if (r.ok) console.log(`\nSigned in as ${r.email}.\nGranted scopes: ${r.scopes}`);
else console.error(`\nSign-in failed: ${r.error}`);
process.exit(r.ok ? 0 : 1);
