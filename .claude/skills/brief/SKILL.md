---
name: brief
description: The user's brief of what is open - urgent things, bills to pay, numbered decisions, what others still owe an answer, and new post. Use when the user asks "what's open?", "what do I need to do?", "anything urgent?", for a daily or morning summary, when they answer a brief ("1 yes, 2 later"), and for a scheduled morning run. Read the admin-assistant skill first.
---

# Brief

One short overview built from the files, in the user's language, never from memory of the conversation.

## 1. Gather

1. Read `brief-state.md` (`notes_read`; may not exist): when the last brief was and which numbers it used. Then `matters_overview` with `writeIndex: true` and `changedSince` = the date of the last brief.
2. Bills: if a bank account is connected, check each entry in `toPay` with `bill_status`. Only `paid` counts: then close the matter with the transaction (`matter_close`), or set `payment: paid` if more is open. For `ambiguous` or `possible`, say it may already be paid.
3. `graph_gaps`: only `relation to confirm` matters here. Without the synced folder, skip it.

## 2. Show

Only the sections that have something, in this order. One line per item: entity and matter, what, date, amount.

1. **Urgent:** overdue or due within 3 days, or a `deadline` within 14 days (name what runs out). A matter's `tasks` are further steps: name one here only if it says itself that it is due now, and don't list the others; they are for questions about that matter. A waiting matter past its date: "time to follow up".
2. **To pay:** every unpaid bill in one list with the total. Offer once to prepare the payment codes.
3. **Your decisions:** each `question` (with its `deadline` date, if it has one), numbered 1, 2, 3 in the overview's order, each understandable on its own, with your suggestion where you have one. After them, at most three relations to confirm, as plain questions ("Is Inkasso Nord collecting for Stadtstrom?"). End with how to answer: "1 yes, 2 later, 3 no".
4. **Waiting on others:** who, and when you follow up.
5. **New since last time:** documents filed and things that happened since the last brief (the new `log.md` lines of the matters in `changed`). Leave it out on the first brief.

Then, briefly, only if it applies:
- Open or waiting matters not checked for 30 days or more: "not checked since …", and offer to check them against mail, scans and the bank.
- `notRecorded`: documents someone put into the folders without noting them anywhere. "3 new documents are not noted yet: … Shall I note them?" Name up to three (`count` has the total); read none of them before the yes. If it only has a `problem`, say in plain words that new documents could not be checked.
- `problems`: say what is wrong in plain words. Fix it with `matter_update` if the note or documents make the value clear, else ask.
- `notMigrated`: "N older notes are not in this overview yet. Shall I convert them?" (`migrate-notes` skill).

If nothing is urgent, to pay, asked, new or not noted yet, answer in one line, e.g. "Nothing needs you today. Next: follow up with the landlord on 12 January." Don't pad it.

No field names or technical words. Example, with invented data:

```
Urgent
- Anna Muster · Stadtwerke: pay 84,20 EUR by Thu 15 Jan

To pay (84,20 EUR)
- Stadtwerke 84,20 EUR. Shall I prepare the payment code?

Your decisions
1. Muster GmbH · Office lease: accept the move-out date of 31 March? I'd say yes.
2. Anna Muster · Gym: cancel the contract?
Answer like "1 yes, 2 later".

Waiting on others
- Tax office: reply to your objection; I'll follow up on 2 February
```

Then write `brief-state.md` (`notes_write`): today's date and one line per numbered decision (number | matter folder | question).

## 3. The answer

Map the numbers to the list the user saw (in this conversation, else `brief-state.md`), not to a fresh overview. Read the matter's note before acting.

For each answer, **write it into the files first** (`matter_update`): a log line with what the user said, `question` removed (or replaced by the next one), and `next_action`, `turn`, `due` as they now are.

- **yes / no:** record it and do the next step, or start a work session if it takes several (see `admin-assistant`). Message an existing work session.
- **A relation:** `matter_update` with `relations` and `answer` (`path` is the note named in the finding). A no is kept, so it isn't asked again.
- **Yes to noting new documents:** read each one (several with the `scan-reader` worker) and record it where it belongs, as `admin-assistant` says: `matter_update` with `documents` and what is open now, or the Expenses index. One outside a matter: file it in its matter, or name it in the entity's `profile.md` or a note next to it. Ask if the entity or matter isn't clear. If the user doesn't care about one, record it all the same with "nothing to do" in the log, so it isn't listed again; a plain "no" leaves them for the next brief.
- **later:** leave it as it is; it comes back next time. A date ("after the 10th") goes into the log and the question, not over a real deadline.
- **"paid", "done":** check the bank or the document; without proof, close on the user's word (`matter_close`, `user`).
- **Unclear:** a "yes" to an either/or question, a number that isn't on the list, a bare "yes" with several questions, an answer that contradicts the files, or a question that changed since the brief. Carry out the clear ones, then ask once about the rest, naming them by matter rather than number. What isn't answered stays open.

A yes to a brief is never the approval to send, sign or post: prepare it, show it, and get a yes to exactly that (ground rule 1 of `admin-assistant`). For bills, one yes may cover the listed payment codes once you have shown payee, IBAN, amount and reference of each; the user still confirms every payment in their bank app.

Finish with what was recorded, in a line or two, and any question still open.

## Morning run

Offer it only after the user has used the brief on request a few times, and only once (note the answer in `preferences.md`). With their yes, set up a daily scheduled task, if the app has them, that runs `mail-inbox`, `scan-inbox` and this brief.

A scheduled run only reads and updates files: it mentions documents not noted yet but leaves them for the user's yes. It may file scans and documents, and record or close matters on bank or document evidence. It never sends, signs, posts, adds calendar events, prepares payments, unsubscribes or changes mail, and it doesn't stop to ask: what needs the user goes into `question`.
