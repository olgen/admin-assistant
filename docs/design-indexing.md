# Design proposal: sources, notes and the index

Status: draft for Eugen, 2026-12-24. Builds on `design-sessions-and-knowledge.md` (sessions, matter fields). The graph index with its three tools (`tools/graph/`) and the text store (`tools/server/src/text-store.ts`, step 1 of section 10), the recording step (step 2), relations in notes (step 3) and the daily check (step 4) are built; the first 75 relations wait for Eugen's answers.

Decided on 2026-12-24:

- **Claude Code only for now.** New parts may rely on its hooks and workers. What protects Cowork users today (approval marks on tools) stays as it is.
- **No Python.** TypeScript run by Node, SQLite from Node (`node:sqlite`), nothing else to install.
- **The text store looks files up by path and checksum.**

Everything else here is a proposal; open points are in section 9.

## 1. Principles

1. **Originals and notes are the source of truth.** Originals (letters, mail, contracts) are the evidence. Notes hold the user's decisions and the assistant's conclusions. Notes can't be rebuilt: a model reading the same letters again would write something else.
2. **Three sources outside Drive.** Gmail, the bank and the calendar are sources too, but not archives: accounts get closed, and the bank delivers only a limited history. What matters is filed to Drive (mail as documents, transactions as CSV).
3. **Everything else can be deleted and rebuilt**: graph, document text, later embeddings. It lives in `~/.admin-assistant/`, never in Drive.
4. **Relations live in the notes, each stored once.** The index works out the other direction.
5. **Every recorded fact names its source.** An agent never confirms its own work; only the user confirms.
6. **Code does what code can.** Finding, matching, linking, writing and checking are code. Models read letters and suggest.
7. **Many readers, one writer.** Workers return records; only the matter tools write to notes.

Drive sync is not a backup: a deletion syncs as well. An independent copy is a separate topic.

### What breaks principle 3 today

| Only on this Mac | Plan |
|---|---|
| Relations (`graph/relations.yaml`) | Move into the notes (section 5) |
| Payment records (`files/payments/payments.json`) | Outcome goes into the matter's log, as the skill already asks; the file is then working state |
| Action log (`actions.log`) | Open, see section 9 |
| List for "not recorded yet" (`documents-before.json`) | Accept the loss: the check starts over, and what is unrecorded then stays in `graph_gaps` (section 4) |
| Undo data of mail cleanups | Accept the loss: only useful for a short time |
| Sign-ins, bank key, signature | Stay here on purpose; set up again on a new Mac |

### Rule: what is indexed, and when

Decided on 2026-12-24:

- **Only the assistant folder is indexed** (`Admin Assistant/Entities`), not the rest of Drive and no other account. What matters gets filed; what is filed can be found.
- **A document is indexed when it is added**, whoever adds it: a tool, a shell command or the user in Finder.
- **A check proves it:** `npm run check:index` lists every document without stored text and why, and fails if there is one.

## 2. Overview

```
Sources                    Kept in Drive                 Rebuildable, on this Mac
scans, Gmail,       file   documents              read   text store   (slow to rebuild: keep)
bank, calendar    ──────►  notes.md, log.md     ──────►  graph index  (rebuilt on every call)
                           Parties/*.md                  embeddings   (later, if needed)
```

Two stores, because they differ in cost. The graph is rebuilt from the notes in about half a second. Document text needs a download and a request to Google per file, so it is kept and updated.

## 3. Text store

`~/.admin-assistant/text/text.db`, SQLite, readable only by the user.

| Table | Columns |
|---|---|
| `files` | `path` (key), `checksum`, `size`, `modified`, `drive_id`, `state` (not tried, pending, failed) |
| `texts` | `checksum` (key), `text`, `squashed` (letters and digits only, so a number is found however it is spaced), `fetched_at` |
| `text_search` | full-text index over `texts` |

Text belongs to the **checksum** (SHA-256 of the content), and a path points to a checksum. So a file that was moved, renamed or copied keeps its text.

### Lookup

| Step | Case | What happens | Cost |
|---|---|---|---|
| 1 | Path known, size and modified date unchanged | Use the stored checksum | none |
| 2 | Path new, but its Drive ID is known with the same size and date | It was moved or renamed: update the path | none |
| 3 | Otherwise | Read the file, compute the checksum | a download if online only |
| 4 | Checksum already has text | Reuse it | none |
| 5 | Checksum has no text | Ask Google for the text, store it | one Drive request |

Why not compute the checksum every time: the Drive app streams files. Measured on 2026-12-24:

| Measurement | Result |
|---|---|
| Documents in the assistant folder | 1,224 (1.3 GB) |
| Of these online only, so reading means downloading | 1,204 |
| Listing all with size and date | 19 ms |
| Computing the checksum of one online-only file (53 KB) | 1.2 s |
| Drive ID in the file attribute `com.google.drivefs.item-id#S` equals the ID the Drive tools use | 235 of 235, 234 of them moved and renamed when filed |
| Reading the attribute of 235 files in one call (`xattr`) | 16 ms |
| Google's text for filed documents | 7 of 7 returned text, 0.4 to 0.6 s each |

The attribute is not documented by Google as far as we know. If it is missing, step 2 is skipped (the checksum still finds a stored text), and a file without stored text waits as `pending`.

### Getting the text

- **Source:** Google's recognised text (`read_file_content`), which includes OCR for scans. No own OCR.
- **Right version:** for files changed in the last two days, ask Drive for size and date first. Another size or an older date in Drive means it is still syncing: `state` is `pending`, retried on the next run. A later date is fine: Drive also counts changes that are not to the content.
- **No text** (blank pages): an empty text is stored, so it isn't asked for again until the file changes. For a file from the last two days it counts as `pending`, because recognition may not be done yet.
- **Which files:** PDF, Word and image files under `Entities/`. Not CSV (bank history), not the notes (the graph reads them directly).
- **`drive_read_text` fills the store as a side effect** and answers from it if the file is unchanged. A letter read for filing isn't requested a second time.
- **Deleted documents:** their text is removed at the end of the next complete run.

### Search

`graph_search` looks in the notes (graph) and in the text store, and says which one a hit comes from. The full-text index belongs to the text store and not to the graph, because the graph is rebuilt on every call and this would make each call slow.

## 4. Indexing workflow

### When a scan or a mail is filed

| Step | What | Who |
|---|---|---|
| 1. Read | Get the text, store it | code |
| 2. Extract | Date, sender, addressee, references, amounts, deadline, parties and stated relations, each with the quoted line | small model (`scan-reader`) |
| 3. Match | Numbers first, then names, against the graph: suggest entity and matter | code |
| 4. File | Rename and move; ask the user if step 3 is unclear or contradicts step 2 | code |
| 5. Record | Log line with a link to the document, fields, relations | code (`matter_update`) |
| 6. Check | Document linked, relation targets exist, quotes occur in the text | code |

**Quotes are checked by code.** The worker must quote the line it took a number or relation from. `matter_update` compares it with the stored text (spacing, line breaks and punctuation don't matter). If a quote doesn't occur, nothing is written, and the assistant has to read the letter again. An amount that none of the documents shows is a warning, because it may be a sum. Dates are only checked through their quote, because deadlines are often calculated. Without stored text (a file just uploaded), the result says that nothing was checked. Small models fill gaps with plausible guesses (section 8), and this catches it cheaply.

**`matter_update` has a new input `documents`** (built): file names in the matter folder, with their quotes; written into the log entry as Markdown links. Before this, 383 log entries existed, 119 named a file, and none linked to one.

**A hook makes sure step 5 happens** (`record-filed.mjs`, built). It notes the documents a session files, with `drive_file`, `drive_upload`, or `cp` and `mv` into the assistant folder. When the assistant finishes an answer, the hook looks whether a note, log or index in the document's folder or above it names the document. If not, the assistant is told once per document and then goes on. Only the session's own documents count, so nobody is bothered with files from another session or from the user; the check before a brief is for those. Shell loops are not followed.

### Whenever something was added

The hook `index-documents.mjs` runs when a session starts, after every answer (at most every two minutes) and when the session ends. It only starts a separate process and is done; that process compares the folder with the store and indexes up to 25 missing documents. So nobody waits for it, and it goes on after the session has ended.

- **Why not only at the end of a session:** a `SessionEnd` hook has 1.5 seconds by default (a plugin can't raise that), can't stop anything, and its output is discarded. Sessions in the desktop app also often stay open. A run at the start catches files added by hand in between.
- **New files are not ready at once.** Drive first has to upload them, and Google has to recognise the text. Until then they are `pending`; the next run tries again.
- **What stays missing is visible:** in `matters_overview` (`documentIndex`) and in the check.
- **One run at a time** (`update.lock`); the last result is in `~/.admin-assistant/text/last-run.json`.
- It does nothing on a Mac where the text store was never used.

The hook covers the index. That a document is also *recorded* is step 5 above and needs the assistant; the reminder there covers it.

### On every question

The graph is rebuilt from the notes, as now. Nothing to maintain, never out of date.

### Daily, or before a brief

Documents that no note, log or index names, and that were added since this check exists: `matters_overview` lists them as `notRecorded` (built, `tools/server/src/not-recorded.ts`). The brief mentions the number and offers to record them; the user decides.

Older unrecorded documents (941 on 2026-12-24) are not listed there. They stay in `graph_gaps`.

**"Added since"** is decided by a list, not by dates. The first run writes down every document below `Entities/` with its path and Drive ID (`~/.admin-assistant/documents-before.json`, one list per assistant folder). Whatever is not on it was added since.

- **Why not dates:** the date of a file stays as it is when it is moved or copied, so a letter scanned in March and dropped in today would count as old.
- **Moved or renamed:** the Drive ID is on the list, so an old document stays old. An old path with another ID is a new file (a new `Scan.pdf` where one was before).
- **Without a Drive ID** (not uploaded yet) the path decides. An old document that had no ID on the list and is moved later shows up as new, which costs one question.
- **Why not in the text store:** it leaves out excluded folders and some kinds, may be deleted at any time, and isn't used on every Mac.
- **If the list is lost** or on a new Mac, the check starts over with what is there then. If it can't be read, the overview says so instead of starting over by itself.

**"Named"** means that a link or path leads to the document, or that its file name occurs in a note, a log or an index kept by hand (`tools/graph/build.ts`, the same rule as in `graph_gaps`). That only its folder is named is not enough: the folder was named before the document came. So a document the user doesn't care about is recorded with "nothing to do", and isn't listed again.

**Kinds:** the same as in the hook `record-filed.mjs`; bank history (CSV) is not listed. It needs the synced folder.

### Existing documents, once

- Fetch text in runs of about 100 files, newest first, three at a time (1 to 2 seconds per document, measured on 2026-12-24 with 88 documents). Stop at the first quota error and continue the next day. Google's limit for reading is not known to us; about 420 uploads used up the quota on 2026-12-18.
- Computing all checksums downloads about 1.3 GB once. That is included in the time per document, so roughly 20 to 40 minutes in total, spread over the runs.
- Then (step 2 of section 10) match by code only: numbers, then names. No model reads old documents in bulk. One is read when its matter comes up.

## 5. Relations in notes

In the front matter of the note they are about:

```yaml
x-aa-relations:
  - type: COLLECTED_BY
    to: /Parties/Inkasso%20Nord.md
    source: 2026-11-02%20Inkasso%20Nord%20Mahnung.pdf
    quote: "Wir vertreten die Stadtstrom GmbH"
    status: stated
```

| `status` | Meaning | Set by |
|---|---|---|
| `stated` | A document says so outright; the quote was found in its text | code, after the check |
| `proposed` | Inferred, or without a checkable quote | code |
| `confirmed` | The user said so | the user's answer, with `by` and `at` |
| `rejected` | The user said no; kept so it isn't proposed again | the user's answer |

- **Stored once**, in the note of the matter or party it is about. `to` is a path from the assistant folder, percent-encoded, as OKF asks.
- **Types** come from a short fixed list (`tools/server/src/relations.ts`), extended when needed. The tool refuses unknown types: the 75 proposals of the prototype used 23, several of them variants of each other; now there are 16.
- **Ended relations** keep their type and get `until: YYYY-MM-DD` (or a year, or `unknown`), instead of types like `FORMER_LANDLORD`.
- **`Parties/<Name>.md`** (`type: Organisation` or `Person`) holds other spellings, contact details and relations to other parties. A party gets a note only if it matters beyond one matter. Otherwise `to` is just the name, with `kind: Person` and `aliases` where needed. The index joins equal names, so nothing breaks if a party gets its note later.
- **The key starts with `x-`** because OKF 0.3 has no typed relations yet, lists them as a future topic and reserves `x-` for additions. Our existing fields (`matter_status`, `due`, …) keep their names: OKF allows them, and renaming would touch every note.
- **What is known better stays:** a proposal never replaces a stated or confirmed relation, and only a new answer replaces the user's. The tool sets the status itself; the assistant can't choose it.
- **What the user is asked:** only `proposed` relations, a few at a time, in the brief or on the review page. `stated` ones are never asked.

The list, read as "this note's subject … `to`":

| Mostly in a matter's note | Mostly in a party's note or an entity's profile |
|---|---|
| `COUNTERPARTY`, `CLIENT`, `BILLED_BY`, `COLLECTED_BY`, `LANDLORD`, `ABOUT`, `PART_OF` | `SHAREHOLDER`, `MANAGING_DIRECTOR`, `LIQUIDATOR`, `LENDER`, `BANK`, `AUTHORITY` (tax office, court, chamber), `ADVISED_BY` (tax advisor, lawyer, notary), `MANAGED_BY`, `CONTACT` |

`CONTACT` replaces the drafted `WORKS_FOR`: stored at the company, so its people need no notes of their own.

**Proposals from a pass over many notes** wait outside the notes, in `~/.admin-assistant/graph/relations.yaml`. The user's yes or no, on the review page or in the chat, writes them into the note and creates the party's note if needed. When all are answered, the file can be deleted.

## 6. Tools

| Tool | Change |
|---|---|
| `matter_update` | New inputs `documents` and `relations`; checks both |
| `drive_read_text` | Stores the text it fetches |
| `graph_search` | Also searches document text; says where a hit comes from |
| `graph_related` | Also uses numbers found in documents |
| `graph_gaps` | Unchanged; the "not recorded yet" list is separate |
| `index_update` (built) | One run of the backlog; reports what it did and what is left |
| `matters_overview` (built) | Also lists documents not recorded yet (`notRecorded`), and per matter the unticked tasks in its note (`tasks`), without those under "Status before migration" |

All of these only read or write on this Mac and in the synced folder, or read from Drive. None sends anything to anyone else.

## 7. Privacy

- The text store holds the full text of letters, including health and bank details, in one file. It is readable only by the user's account and relies on the Mac's disk encryption.
- Search returns short excerpts, not whole letters.
- Folders can be excluded: `"textStoreExclude": ["Entities/<Entity>/<Folder>"]` in `~/.admin-assistant/config.json`.
- Deleting `~/.admin-assistant/text/` removes all of it; nothing else depends on it.

## 8. What we take from okf-skills

[okf-skills](https://github.com/ekar-is/okf-skills) is an independent, MIT-licensed toolkit for the Open Knowledge Format (OKF). Read on 2026-12-24 at `939e9c1`; its code was not run.

| Part | Decision |
|---|---|
| Rules: agents never confirm their own work; one writer | Adopt |
| `verified` counts only if it is newer than the last change (`generated.at`) | Adopt when notes get `generated` |
| `sources` in front matter | Use for facts in the body; log entries use links |
| Its `Stop` hook ("knowledge changed, notes didn't") | Same idea, own hook (section 4): theirs looks at git changes |
| Validator | Python. We port the few rules we need into the check in step 6 |
| Graph page, search server | Skip: ours cover typed relations, bills, todos and documents |
| History import | Skip: made for git repositories |

Two results from its own benchmarks shaped this design. They are single experiments on software repositories, so a hint and not proof:

- Without a required step, agents updated the documentation in 43 of 100 runs; with it, in 100 of 100.
- The small model extracted facts about as well as the larger one, but filled gaps in the evidence with plausible continuations.

OKF 0.3 changes little for us: our links are standard Markdown, and paths in our new fields follow its rules. We raise `okf_version` when step 3 of section 10 is done.

## 9. Open decisions

| Decision | Recommendation |
|---|---|
| Which relations need the user's yes | Only inferred ones (`proposed`); `stated` ones are recorded with their quote |
| Notes for organisations and people | Only for those that matter beyond one matter |
| Folders to leave out of the text store | None to begin with |
| `actions.log` in Drive | Copy it monthly: it is the only record of what the assistant sent |
| Who starts the check for unrecorded documents | Part of the overview, so of every brief (built); a schedule later |
| Embeddings | Not now. Decide once full-text search has been used on real questions and missed something |

## 10. Build order

Each step is useful on its own.

| Step | Contents | Done when |
|---|---|---|
| 1. Text store (built) | Tables, lookup, `drive_read_text` stores, `graph_search` searches it, `index_update` for the backlog | A filed letter is found by a word inside it; moving it causes no new request |
| 2. Recording (built) | `documents` in `matter_update`, worker returns quotes, check, hooks | Every newly filed document is linked from its log |
| 3. Relations in notes (built) | `relations` in `matter_update`, `Parties/`, the 75 proposals reviewed and moved | `relations.yaml` is gone (waits for the 75 answers) |
| 4. Daily check (built) | "Not recorded yet" in the brief, tasks in `matters_overview` | A PDF dropped into a folder shows up in the next brief |

Checked while building step 1: Google also returns text for photos (6 of 6 JPEGs).

Still open:

- how long after an upload Google's text is available;
- how good the recognised text is: a rough check for garbled words found none in the first 27 documents, but nobody compared it with the originals;
- the daily limit for reading.

## 11. Later: moving to Bun

Decided on 2026-12-24: build on Node for now, keep a move to [Bun](https://bun.sh) open.

Tried in a scratch copy with Bun 1.3.14:

| Part | Result |
|---|---|
| Tests | All 41 passed after changing `tools/graph/sqlite.ts` |
| Tool server, from source and as the plugin bundle | Starts and lists its tools; ready in 0.24 s instead of 0.35 s from source, 0.14 s instead of 0.20 s as a bundle |
| Letter PDF, form filling, signing | Work |
| Graph page | Works, but `maxHeaderSize` is ignored: large cookies give error 431 |
| Google, mail and bank calls | Not tried |

**When to look again:** if the assistant should ship as one app file without a separate runtime, or if start time starts to matter.

**What a move needs:**

- `tools/graph/sqlite.ts`: Bun 1.3.14 has no `node:sqlite`. Newer versions list it as supported (not tried); otherwise `bun:sqlite` with `strict: true` and a small adapter for `columns()` and `isOpen`.
- `start.sh` in the plugin: find or download Bun (about 67 MB instead of about 30 MB).
- The hooks: they call `node` by name. They guard sending, signing and the signature image, so they must move in the same step.
- `package.json`: tests (`bun test` runs our `node:test` files), scripts, and the bundler if esbuild is to go.
- A check of everything that talks to Google, the bank and the letter service.

**Until then:** all SQLite access goes through `openDatabase` in `tools/graph/sqlite.ts`, and nothing else imports `node:sqlite` except for its types.
