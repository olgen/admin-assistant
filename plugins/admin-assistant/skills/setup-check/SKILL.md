---
name: setup-check
description: Check that the admin-assistant plugin is installed and working on this computer. Use when the user asks to test, check or diagnose the admin assistant setup.
---

# Admin assistant setup check

Run these steps in order and report each result in one line.

1. Call the `assistant_diagnostics` tool. Report the host, the Node version, and which Google Drive folders it can see.
2. Call `outbox_prepare_test` with recipient "test@example.invalid", subject "admin-assistant test" and a one-line body. Report the draft id.
3. Call `outbox_send_test` with that draft id. This is a simulated send: nothing leaves the computer. It must stop and ask the user for approval first. Report whether an approval prompt appeared and what the user chose.

Finish with a short verdict: tools reachable yes/no, approval prompt shown yes/no.
