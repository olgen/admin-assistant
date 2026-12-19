---
name: setup-check
description: Check and finish the admin-assistant setup on this computer (Google connection, Drive folders, profile, signature). Use when the user asks to set up, test, check or diagnose the admin assistant, or when its tools report that something isn't set up.
---

# Admin assistant setup check

Go through these steps in order. Report each in one plain line (✓ or ✗ and what it means). Stop at the first problem the user has to fix, and explain the fix in simple steps.

1. **Tools reachable.** Call `assistant_diagnostics`. If the tool is missing or fails, the assistant's tool server isn't running. Likely causes: Node.js is missing (the fix is `brew install node`, then restart the Claude app); the session runs in the cloud instead of on this Mac; or, when running from a checkout of the repository, `npm install` hasn't been run there or the `admin-assistant` server wasn't approved.
2. **Google connected.** In the diagnostics, `google.signedIn` must be true and `google.email` should be the user's personal account. Ask the user to confirm the address. If not signed in, or it's the wrong account, call `google_sign_in`. Before the call, tell the user what they will see in the browser:
   - Pick their **personal** Google account (not a work account).
   - "Google hasn't verified this app": expected. Click **Advanced**, then **Go to admin-assistant (unsafe)**. The app is shared among a few people who know each other; it is not reviewed by Google, and it runs only on their own Mac.
   - Tick **Select all**, then **Continue**. Then "admin-assistant is signed in" appears and they can close the tab.
   If the default browser has the wrong account, give them the link from the tool's result to open in another browser. If the result says "waiting", call `google_sign_in` again once they are done. A work (Google Workspace) account may be blocked by its admin; the personal account is the right one anyway.
3. **Drive folders.** Call `assistant_setup`. It creates or finds "Admin Assistant" in My Drive and looks for the scan folder "Document Scans". If no scan folder was found, ask the user what the folder their scanning app saves to is called, and call `assistant_setup` again with `scanFolderName`.
4. **Reading works.** Call `scans_list` with limit 3 and `mail_search` with `newer_than:7d` and pageSize 3. Report only counts and dates, not content. If `mail_search` returns an `omitted` note with `DATA_PROTECTION_POLICY`, the account is a Google Workspace account whose admin's data protection settings keep mail from this app: tell the user plainly, and suggest their personal Google account (sign in again with `google_sign_in` and `restart: true`) or asking their admin.
5. **Profile.** `notes_read` `profile.md`. If it doesn't exist, ask the user for name, postal address and preferred sign-off, and write it.
6. **Signature.** `signatureSetUp` in the diagnostics. If false, the signature can be set up later: the user signs a blank PDF in Preview, then `tools/extract-signature.py` turns it into the stored image. It's optional.
7. **Local Drive folder (optional).** `ls -d ~/Library/CloudStorage/GoogleDrive-*/"My Drive"/"Admin Assistant"`. If it exists, file work can happen locally (see the `admin-assistant` skill). Check that the Drive app is signed in with the personal account, not a work account. If missing, suggest `brew install --cask google-drive` and signing in; it is not required.
8. **Approval prompts.** Tell the user: whenever the assistant sends, signs or posts something, the app will ask them first, and Google may ask its own "Allow once / Don't allow" question too. Both are expected. No test is needed.

Finish with a short summary: what works, what's missing, and the next step.
