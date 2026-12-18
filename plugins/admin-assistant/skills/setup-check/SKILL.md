---
name: setup-check
description: Check that the admin-assistant plugin is installed and working on this computer. Use when the user asks to test, check or diagnose the admin assistant setup.
---

# Admin assistant setup check

Run these steps in order and report each result in one line.

1. Call the `assistant_diagnostics` tool. Report the host, the Node version, and which Google Drive folders it can see.
2. Call `outbox_prepare_test` with recipient "test@example.invalid", subject "admin-assistant test" and a one-line body. Report the draft id.
3. Call `outbox_send_test` with that draft id. This is a simulated send: nothing leaves the computer. The app should show the user an approval prompt before it runs.

Important: you cannot see that prompt. If the tool returns "simulated send logged", the user approved it; if it was declined or blocked, you get an error instead. Do not conclude that no prompt appeared just because the call succeeded. Ask the user: "Did an approval prompt appear before the simulated send?"

Finish with a short verdict: tools reachable yes/no, which host they run on, and the user's answer about the approval prompt.
