---
name: setup-check
description: Set up, check or repair the admin-assistant plugin on this Mac (Google sign-in, Drive folders, profile, signature, updates). Use whenever the user says "set up the admin assistant", asks to test, check or diagnose it, has just installed the admin-assistant plugin, or when its tools report that something isn't set up.
---

# Admin assistant setup check

Go through these steps in order. Report each in one plain line (✓ or ✗ and what it means). Stop at the first problem the user has to fix, and explain the fix in simple steps.

1. **Tools reachable.** Call `assistant_diagnostics`. If the tool is missing or fails, the assistant's tool server isn't running. Likely causes: in Cowork, the task runs inside a project (start a new task outside any project, on this Mac) or the plugin was installed for Claude Code only (Cowork needs its own install: Plugins → Add → Add marketplace `olgen/admin-assistant`, then **+** on the plugin); Node.js is missing (the fix is `brew install node`, then restart the Claude app); the session runs in the cloud instead of on this Mac; or, when running from a checkout of the repository, `npm install` hasn't been run there or the `admin-assistant` server wasn't approved.
2. **Google connected.** In the diagnostics, `google.signedIn` must be true and `google.email` should be the user's personal account. Ask the user to confirm the address. If not signed in, or it's the wrong account, call `google_sign_in` (with `restart: true` to switch accounts). Before the call, tell the user what they will see in the browser:
   - Pick their **personal** Google account (e.g. @gmail.com). A company account (Google Workspace) usually doesn't work: its admin's data protection settings can keep all mail from this app, even when the sign-in succeeds.
   - "Google hasn't verified this app": expected. Click **Advanced**, then **Go to admin-assistant (unsafe)**. The app is shared among a few people who know each other; it is not reviewed by Google, and it runs only on their own Mac.
   - Tick **Select all**, then **Continue**. Then "admin-assistant is signed in" appears and they can close the tab.
   If the default browser has the wrong account, give them the link from the tool's result to open in another browser. If the result says "waiting", call `google_sign_in` again once they are done: it keeps waiting for the same sign-in and doesn't open the browser again.
3. **Drive folders.** Call `assistant_setup`. It creates or finds "Admin Assistant" in My Drive and looks for the scan folder "Document Scans". If no scan folder was found, ask the user what the folder their scanning app saves to is called, and call `assistant_setup` again with `scanFolderName`.
4. **Reading works.** Call `scans_list` with limit 3 and `mail_search` with `newer_than:7d` and pageSize 3. Report only counts and dates, not content. If `mail_search` returns an `omitted` note with `DATA_PROTECTION_POLICY`, the account is a Google Workspace account whose admin's data protection settings keep mail from this app: tell the user plainly, and suggest their personal Google account (sign in again with `google_sign_in` and `restart: true`) or asking their admin.
5. **Profile.** `notes_read` `profile.md`. If it doesn't exist, ask the user for name, postal address and preferred sign-off, and write it.
6. **Signature.** `signatureSetUp` in the diagnostics. If false, the signature can be set up later; it's optional. The user signs a blank PDF in Preview; `tools/extract-signature.py` in the admin-assistant repository on GitHub turns it into the stored image (the plugin doesn't include it yet).
7. **Local Drive folder (optional).** `ls -d ~/Library/CloudStorage/GoogleDrive-<signed-in address>/*/"Admin Assistant"`. Only the synced Drive of the signed-in account counts. If it exists, file work can happen locally (see the `admin-assistant` skill). If missing, suggest `brew install --cask google-drive` and signing in there with the same Google account; it is not required.
8. **Approval prompts.** Tell the user: whenever the assistant sends, signs or posts something, the app will ask them first, every time ("Allow once"), and Google may ask its own "Allow once / Don't allow" question too. Both are expected. No test is needed.
9. **Updates.** The plugin updates from the `olgen/admin-assistant` repository on GitHub. Explain how to keep it current, for the app the user is in:
   - **Cowork:** Plugins → the admin-assistant marketplace has **Sync automatically**; it only works once the Claude GitHub App has access to the repository (the app offers **Grant access**). Without it, use **Check for updates** in the marketplace's menu now and then.
   - **Claude Code:** check `~/.claude/settings.json`: under `extraKnownMarketplaces`, the `admin-assistant` entry should have `"autoUpdate": true`. If it's missing, offer to add it (only with the user's yes), or point to `/plugin` → Marketplaces.
   Cowork and Claude Code install plugins separately: to use the assistant in both, install it in both.

Finish with a short summary: what works, what's missing, and the next step, e.g. "go through my new post" or "check my mail from the last week".
