---
name: scan-inbox
description: Process the scan inbox: go through scanned letters newest first, work out whose they are (entity) and what they belong to (matter), rename and file them into Entities/<Entity>/Matters/<Matter>, pull in related scans from the inbox, and hand the new documents to that matter's session. Use when the user asks to process, sort or file their post or scans ("go through my new post", "process the inbox", "what came in this week?", "sort my AOK letters").
---

# Scan inbox

Goal: every scan in the inbox ends up with a clear name in the right `Entities/<Entity>/Matters/<Matter>` folder, and the session responsible for that matter knows it arrived. This skill **files**; working on the content (notes, deadlines, replies) is the matter session's job.

Read the `admin-assistant` skill first (entities, matters, sessions tree, ground rules).

Work token-efficiently: each step of this conversation re-reads everything loaded in it. Let the `scan-reader` worker (small model) read letters; don't read letter texts here.

## 0. Prepare

- `notes_read` `entities.md`; `notes_list` each entity's `Matters` to know the exact folder names.
- `notes_read` `inbox-skipped.md` (may not exist): scans listed there were looked at before and fit nowhere; leave them out.
- `scans_list` (newest first, `limit` about 30). Scans still in the scan folder are unprocessed. Tell the user how many there are in total.

A run stops after about **20 scans** or when the user says stop. Later runs start again from the newest.

## 1. Take the newest scan and read it

Take the newest scan not yet processed or skipped. Start the `scan-reader` worker with it (you may add the next few newest scans to the same run to save a step) and give it `entities.md`'s table and the list of matter folders, so it can suggest entity and matter.

## 2. Identify entity and matter

- **Entity:** whose paperwork it is. The content decides, not only the name on the envelope: AOK writing to Eugen about Thunder Labs' employer contributions belongs to Thunder Labs.
- **Matter:** usually the sending organisation (`AOK`, `Heimstaden`, `Finanzamt`), or the topic for a company (`Liquidation`). Reuse an existing folder's exact name.
- **Invoice or receipt** (the record says `expense: yes`, entity is a company): follow the `expenses` skill instead of the matter folder: it files into the company's `Expenses/<year>` folder and index. A person's private bills and non-purchase documents stay matters.
- **Clear** (entity obvious, matter exists or a new matter folder is the obvious choice): go on without asking.
- **Unclear** (two plausible entities or matters, or a new entity would be needed): ask the user in one short question with your suggestion, and carry on with other scans meanwhile.
- **Fits nowhere** (advertising, private photos, unreadable, blank): leave it in the inbox and add a line to `inbox-skipped.md` (`- <scan title> | <id> | <reason>`), so later runs don't read it again.

## 3. File

- Name: `YYYY-MM-DD Sender Subject.pdf`: the letter's own date (ISO first), sender's short name, then a 2–5 word subject in the letter's language, e.g. `2026-12-12 AOK Beitragsbescheid.pdf`. If the name exists already, add a distinguishing word.
- `drive_file` with `folderPath: Entities/<Entity>/Matters/<Matter>` (missing folders are created). File a group in one call.
- A scan with several letters (`letters` > 1): file it under its main letter and say so in the handover ("contains 3 letters: …"). Don't split it.
- Moving and renaming can be undone; no yes is needed for clear cases. Report what you filed.

## 4. Pull in related scans

For each entity/matter you just filed into, look for more of its scans in the inbox:
- `scans_list` with `textContains` set to the strongest identifiers from the record: reference or customer number first, then the sender's name (several searches if needed);
- leave out what is already filed or skipped; read the hits with one `scan-reader` run;
- file those that clearly belong to the same entity and matter (step 3); anything else waits for its own turn in step 1.

## 5. Hand over to the matter session

Skip this step if this session is itself that matter's session.

Otherwise, for each entity/matter that received documents:
1. Find its session as the `admin-assistant` skill describes ("Finding a session": Entities → entity → matter, by `startedBy`).
2. If it doesn't exist, find the entity session (title `<Entity>`) and message it to start the matter session; if there is no entity session either, start it (title `<Entity>`, folder `Entities/<Entity>`) and ask it to start the matter session. Session briefs follow the "Sessions: one tree" section of the `admin-assistant` skill.
3. Message the matter session (via its entity session if you had to have it started) with the handover:

   ```
   New documents in Entities/<Entity>/Matters/<Matter>:
   - <new file name> (date, sender, subject; deadline/action if any; "contains N letters" if so)
   Please read them, update notes.md (History, Status, References; identifiers of the entity into its profile.md), and tell the user about deadlines and what needs doing.
   ```

   Include the scan-reader records for those files, so the handler doesn't have to read them again unless it needs details.

## 6. Next scan, then report

Go back to step 1 until the stop condition. Then report in a few lines: how many filed, into which matters (with links to their sessions), questions still open, how many scans are left in the inbox, how many were skipped.

## Without workers or sessions

If the app can't start a worker: `drive_read_text` with `maxChars: 1500` per scan is enough for letterhead, addressee, date and subject. If sessions can't be started (e.g. Cowork): after filing, update the matter's `notes.md` yourself (History line per document, Status with deadlines) and report.
