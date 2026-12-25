---
name: scan-inbox
description: Process the scan inbox: go through scanned letters newest first, work out whose they are (entity) and what they belong to (matter), rename and file them into Entities/<Entity>/Matters/<Matter>, pull in related scans from the inbox, and record what is now open in each matter. Use when the user asks to process, sort or file their post or scans ("go through my new post", "process the inbox", "what came in this week?", "sort my AOK letters").
---

# Scan inbox

Goal: every scan in the inbox ends up with a clear name in the right `Entities/<Entity>/Matters/<Matter>` folder, and the matter shows what it means: deadline, amount, next step. This skill **files and records**; replies and other work on the content come after.

Read the `scaryletters` skill first (entities, matters, ground rules).

Work token-efficiently: each step of this conversation re-reads everything loaded in it. Let the `scan-reader` worker (small model) read letters; don't read letter texts here.

## 0. Prepare

- `notes_read` `entities.md`, and `filing.md` if it exists; `notes_list` each entity's `Matters` to know the exact folder names.
- `notes_read` `inbox-skipped.md` (may not exist): scans listed there were looked at before and fit nowhere; leave them out.
- `scans_list` (newest first, `limit` about 30). Scans still in the scan folder are unprocessed. Tell the user how many there are in total.

A run stops after about **20 scans** or when the user says stop. Later runs start again from the newest.

## 1. Take the newest scan and read it

Take the newest scan not yet processed or skipped. Start the `scan-reader` worker with it (you may add the next few newest scans to the same run to save a step) and give it `entities.md`'s table and the list of matter folders, so it can suggest entity and matter.

## 2. Identify entity and matter

- **Entity:** whose paperwork it is. The content decides, not only the name on the envelope: AOK writing to Eugen about Thunder Labs' employer contributions belongs to Thunder Labs.
- **Look up the numbers first:** `graph_search` with a customer, contract, case or meter number from the record. A number that already stands in a matter's note is a stronger hint than the sender's name; if number and name point to different matters, ask.
- **Matter:** usually the sending organisation (`AOK`, `Heimstaden`, `Finanzamt`), or the topic for a company (`Liquidation`). Reuse an existing folder's exact name.
- **Invoice or receipt** (the record says `expense: yes`, entity is a company): follow the `expenses` skill instead of the matter folder: it files into the company's `Expenses/<year>` folder and index. A person's private bills and non-purchase documents stay matters.
- **Clear** (entity obvious, matter exists or a new matter folder is the obvious choice): go on without asking.
- **Unclear** (two plausible entities or matters, or a new entity would be needed): ask the user in one short question with your suggestion, and carry on with other scans meanwhile.
- **Fits nowhere** (advertising, private photos, unreadable, blank): leave it in the inbox and add a line to `inbox-skipped.md` (`- <scan title> | <id> | <reason>`), so later runs don't read it again.

## 3. File

- Name: `YYYY-MM-DD Sender Subject.pdf`: the letter's own date (ISO first), sender's short name, then a 2–5 word subject in the letter's language, e.g. `2026-12-12 AOK Beitragsbescheid.pdf`. If the name exists already, add a distinguishing word.
- `drive_file` with `folderPath: Entities/<Entity>/Matters/<Matter>` (missing folders are created). File a group in one call. If `filing.md` exists, the user has their own folders: use the `Documents/…` folder it names, and create the matter's note as usual (`scaryletters` skill, "Files").
- A scan with several letters (`letters` > 1): file it under its main letter and say so in the log line ("contains 3 letters: …"). Don't split it.
- Moving and renaming can be undone; no yes is needed for clear cases. Report what you filed.

## 4. Pull in related scans

For each entity/matter you just filed into, look for more of its scans in the inbox:
- `scans_list` with `textContains` set to the strongest identifiers from the record: reference or customer number first, then the sender's name (several searches if needed);
- leave out what is already filed or skipped; read the hits with one `scan-reader` run;
- file those that clearly belong to the same entity and matter (step 3); anything else waits for its own turn in step 1.

## 5. Record in the matter

For each matter that received documents, read its note first, then from the scan-reader records:
- `matter_update`, one call per document: `documents` with its file name (or its full `Documents/…` path) and the `quotes` from the record (they are checked, and the document is linked in the log), a `log` line (date, sender, subject; "contains N letters" if so) and the fields as they now are: `next_action`, `turn`, `due`, `deadline`, `amount`, `payment`, `checked`, and the status (`info` if nothing is to be done). A new matter gets `title`, `matter_status` and `description`.
- A more urgent item already open stays in the fields; add the new one to the task list in the note.
- Anything the user must decide goes into `question`. If the record isn't enough to tell, read the letter before writing.
- `relations`: what the record names under `parties`, and the sender as `COUNTERPARTY` if the matter has none yet, with the quote. Don't repeat what the note already has, and don't derive relations the letter doesn't state.
- If it refuses a quote, read that letter yourself (`drive_read_text`) and correct the value; never just drop the quote. A warning about the amount means the same: check it.
- Contact and reference numbers go into the note's body, identifiers of the entity into its `profile.md`.

A matter whose note is not converted yet can't be updated: say what arrived and offer `migrate-notes`. If a work session exists for the matter, message it after recording.

## 6. Next scan, then report

Go back to step 1 until the stop condition. Then report in a few lines: how many filed and into which matters, deadlines and questions first, how many scans are left in the inbox, how many were skipped.

## Without workers

If the app can't start a worker: `drive_read_text` with `maxChars: 1500` per scan is enough for letterhead, addressee, date and subject.
