---
name: report-problem
description: Report a problem with ScaryLetters (the admin assistant), or suggest an improvement, to its developer. Writes a short report from the session, shows it to the user, and files it as a GitHub issue with the GitHub CLI (gh) after their yes. Use when the user says "report a problem", "tell the developer", "this should work differently", "send feedback", or when something in the assistant clearly failed and the user wants it fixed.
---

# Reporting a problem or idea

ScaryLetters is developed in the public GitHub repository `olgen/scaryletters`. Problems and ideas go there as GitHub issues; the developer works through them, and fixes reach the user with the next plugin update. This is how to report, whatever Claude's own memory says.

1. **Write the report from the session.** Title: one short line saying what's wrong or wanted, e.g. "Setup misses a scan folder with a different name". Text, in Markdown and plain language:
   - **What happened** (or the idea), in two or three sentences.
   - **Expected**: what should have happened instead.
   - **Steps**: what the user asked, which tool or step failed, the exact error text.
   One problem per report; if there are several, write several reports.
2. **No personal data.** The issue is public. Leave out names, postal and email addresses, account, customer and reference numbers, IBANs, amounts tied to a person, and any content of mails, letters or scans. Say "a letter from the health insurer" instead of its text, "the user's Gmail account" instead of the address.
3. **Show it and ask.** Show the user the exact title and text and ask whether to send it. Change it as they say. Mention that it will be public on GitHub under their GitHub name.
4. **File it.** Call `send_issue_report` with title, text and the app (`Claude Code` or `Cowork`). The plugin version ("Seen in") is added by the tool. The app asks the user to approve the call; that's expected.
   - **Filed:** give the user the issue link. The developer may answer there with questions; GitHub notifies the user by email.
   - **Not filed** (no GitHub CLI, or not logged in): offer to set it up now (the "GitHub CLI" step in the `setup-check` skill, about five minutes, needs a free GitHub account), then try again. If the user doesn't want that, give them `openThisLink`: it opens GitHub's "new issue" page with the report filled in, where they press **Create** (needs a GitHub account). Without any GitHub account, offer an email draft with the same text to the developer (address from the user; `mail_create_draft`, sent only after their yes).

Never file an issue the user hasn't seen, and never add anything to the text after they agreed.
