---
name: scan-intake
description: Go through scanned letters in the user's Drive scan folder, rename and file them into matter folders, and update the matter notes. Use when the user asks to process, sort or file their post or scans ("go through my new post", "sort my AOK letters", "what came in this week?").
---

# Scan intake

Goal: every scanned letter ends up with a clear name in the right matter folder, and the matter's notes know what it said.

Work token-efficiently. Each step of this conversation re-reads everything loaded in it, so keep this conversation to a few steps and let workers do the bulk:
- `scan-reader` (small model) reads the letters and returns short records;
- `scan-filer` files the approved batch and writes the notes.
This conversation only finds the scans, shows the table, gets the user's yes and reports. Don't read letter texts or notes here unless the user asks about them.

## 1. Find the scans

- New post: `scans_list` (newest first). Scans still in the scan folder are unfiled.
- One organisation: `scans_list` with `textContains` (e.g. `AOK`, a customer number) and `order: "oldest"` to go through a matter's history in order. `totalMatches` says how many there are.
- Take up to about 15 scans per round. Tell the user how many there are in total.

## 2. Read them with the worker

Start the `scan-reader` agent once for the whole round (not once per letter). Give it the list of file ids and titles and, if sorting by organisation, that organisation's name. It returns one record per scan: date, sender, subject, type, references, amounts, deadline, action, summary, suggested file name.

Without a worker (e.g. the app can't start one): call `drive_read_text` with `maxChars: 1500` per scan to read letterhead, date and subject, and only read further where needed.

## 3. Propose

1. Read `entities.md` and `notes_list` the `Matters` of the likely entities to reuse existing folders and their exact names. First decide **whose** letter it is: the addressee (the user personally, or one of their companies) is the entity. A letter to "Thunder Labs GmbH" goes under `Entities/Thunder Labs/…`, a letter to the user under the person's entity.
2. Show the user one table, introduced as a proposal ("I propose filing these as follows; nothing has been moved yet"): current name → new name → target folder (`Entities/<Entity>/Matters/<Organisation>`), with one line per scan about what it is. Flag:
   - scans that only mention the organisation but come from someone else (suggest their own matter);
   - scans that contain several letters;
   - anything with an open deadline or a requested action.
3. Moving and renaming can be undone, so one yes covers the batch. If the user changes a line, use their version.

File names: `YYYY-MM-DD Organisation Subject.pdf` with the letter's own date. If two files would get the same name, add a short distinguishing word.

## 4. File and update notes (worker)

After the user's yes, start the `scan-filer` agent once. Give it the approved table (file id, new name, target folder) and the scan-reader records of those scans, unchanged. It files everything with one `drive_file` call, writes `notes.md` for each matter (contacts, references, status with deadlines, dated history) and adds the entity's identifiers to its `profile.md`.

`drive_file` and the notes tools work on the local Drive folder when the scans are on disk (the tool results say `source: "local"`), so a Drive quota error doesn't stop filing; it only stops `scans_list` and `drive_read_text`.

Without a worker: call `drive_file` once with all items, then update each matter's `notes.md` and the entity's `profile.md` yourself in the same way.

## 5. Report

End with a short summary based on the filer's report: how many filed and where, which deadlines or actions are open (with dates), and anything that needs the user's decision. Don't repeat every record.
