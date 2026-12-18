---
name: setup-check
description: Check and finish the admin-assistant setup on this computer (Google connection, Drive folders, signature, approval prompts). Use when the user asks to set up, test, check or diagnose the admin assistant, or when its tools report that something isn't set up.
---

# Admin assistant setup check

Go through these steps in order. Report each in one plain line (✓ or ✗ and what it means). Stop at the first problem the user has to fix, and explain the fix in simple steps.

1. **Tools reachable.** Call `assistant_diagnostics`. If the call fails, the plugin isn't running on this computer: in Cowork, the task must run locally with a folder selected, not in the cloud.
2. **Google connected.** In the diagnostics, `google.signedIn` must be true and `google.email` should be the user's personal account. Ask the user to confirm the address. If not signed in: the one-time Google setup in `docs/setup-google.md` of the admin-assistant repository is needed (create the Google project, then sign in). Offer to walk them through it step by step.
3. **Drive folders.** Call `assistant_setup`. It creates or finds "Admin Assistant" in My Drive and looks for the scan folder "Document Scans". If no scan folder was found, ask the user what the folder their scanning app saves to is called, and call `assistant_setup` again with `scanFolderName`.
4. **Reading works.** Call `scans_list` with limit 3 and `mail_search` with `newer_than:7d` and pageSize 3. Report only counts and dates, not content.
5. **Profile.** `notes_read` `profile.md`. If it doesn't exist, ask the user for name, postal address and preferred sign-off, and write it.
6. **Signature.** `signatureSetUp` in the diagnostics. If false, the signature can be set up later: the user signs a blank PDF in Preview, then `tools/extract-signature.py` turns it into the stored image. It's optional.
7. **Approval prompt.** Call `outbox_prepare_test` (recipient "test@example.invalid", subject "admin-assistant test", one-line body), then `outbox_send_test` with the draft id. This is a simulated send; nothing leaves the computer. The app should show the user an approval prompt first. You cannot see that prompt: a successful result means the user approved, a refusal means they declined. Ask: "Did an approval prompt appear before the simulated send?"

Finish with a short summary: what works, what's missing, and the next step.
