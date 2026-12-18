---
name: scan-intake
description: Go through scanned letters in the user's Drive scan folder, rename and file them into matter folders, and update the matter notes. Use when the user asks to process, sort or file their post or scans ("go through my new post", "sort my AOK letters", "what came in this week?").
---

# Scan intake

Goal: every scanned letter ends up with a clear name in the right matter folder, and the matter's notes know what it said. Work token-efficiently: the full text of letters is read by the `scan-reader` worker, not in this conversation.

## 1. Find the scans

- New post: `scans_list` (newest first). Scans still in the scan folder are unfiled.
- One organisation: `scans_list` with `textContains` (e.g. `AOK`, a customer number) and `order: "oldest"` to go through a matter's history in order. `totalMatches` says how many there are.
- Take up to about 15 scans per round. Tell the user how many there are in total.

## 2. Read them with the worker

Start the `scan-reader` agent once for the whole round (not once per letter). Give it the list of file ids and titles and, if sorting by organisation, that organisation's name. It returns one record per scan: date, sender, subject, type, references, amounts, deadline, action, summary, suggested file name.

Without a worker (e.g. the app can't start one): call `drive_read_text` with `maxChars: 1500` per scan to read letterhead, date and subject, and only read further where needed.

## 3. Propose, then file

1. Read `Matters/` with `notes_list` to reuse existing matter folders and their exact names.
2. Show the user one table: current name → new name → target folder (`Matters/<Organisation>`), with one line per scan about what it is. Flag:
   - scans that only mention the organisation but come from someone else (suggest their own matter);
   - scans that contain several letters;
   - anything with an open deadline or a requested action.
3. After the user's yes for the batch, call `drive_file` for each scan (new title and folder). Moving and renaming can be undone, so one yes covers the batch. If the user changes a line, use their version.

File names: `YYYY-MM-DD Organisation Subject.pdf` with the letter's own date. If two files would get the same name, add a short distinguishing word.

## 4. Update the notes

For each matter touched, read `Matters/<Organisation>/notes.md` (create it if missing, using the layout from the admin-assistant skill) and write it back with:

- **Contact:** sender addresses or contact people found in the letters.
- **References:** customer, insurance, case numbers (each once).
- **Status:** open questions, requested actions and deadlines, newest first, with dates. Mark items that later letters resolved.
- **History:** one dated line per letter: `- 2024-06-11 Beitragsbescheid 2024: new monthly contribution 123,45 € (file: 2024-06-11 AOK Beitragsbescheid.pdf)`.

Personal identifiers that belong to the user rather than one letter (insurance number, tax ID) also go into `profile.md`.

## 5. Report

End with a short summary: how many filed and where, which deadlines or actions are open (with dates), and anything that needs the user's decision. Don't repeat every record.
