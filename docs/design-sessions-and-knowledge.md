# Design proposal: sessions, knowledge and the daily interaction

Status: agreed by Eugen on 2026-12-23, including the recommendations in section 8. Built in 0.21.0 (`matters.ts`, `matters-tools.ts`, `migrate-tools.ts`, skills `brief` and `migrate-notes`).

## 1. Why change

Findings from the current setup (Eugen's own tree and Drive folder, 2026-12-23):

| Finding | Evidence |
|---|---|
| Many sessions, few open matters | 25 live sessions, about 30 archived. 44 matter notes, of which about 25 say "resolved" or "information only" and 8 to 10 have something open. |
| Questions are scattered | 11 sessions waited for input at the same time. The top session's messages are mostly relays of questions that sit in other sessions. |
| No overview | Status is free text inside each `notes.md`. An overview means reading 44 files or asking sessions. |
| Conflicting state | The top session missed a payment the entity session had already seen in the bank. One claim (ASZ Inkasso) is filed under one matter and handled by another matter's session. |
| Routing overhead | Every request passes Admin Assistant → Entities → entity → matter. The top session's transcript has 2,339 messages. Sessions were rebuilt up to three times. |

The filing of documents in Drive (`Entities/<Entity>/Matters/<Matter>/`) works and stays.

## 2. Principles

Taken from comparable projects (sources in section 9):

1. **State lives in files, sessions are disposable.** Any session can be closed and a new one started from the files without loss.
2. **One place says what is open.** Every overview is generated from it; nothing is kept twice.
3. **Facts and intentions are separate.** Facts and history stay next to the documents. What is open, whose turn it is and when it is due are structured fields.
4. **Flat, not a tree.** The user talks to one session. Work sessions exist only for matters that need real work, and only while they do.
5. **Long-lived only for standing duties.** Inboxes and bills are routines, not sessions.
6. **Close on evidence.** A bill is closed when the bank shows the payment or the user says so.
7. **One queue for the user.** All pending questions appear in one list and can be answered in one place.

## 3. The format: OKF conventions plus our own matter fields

The notes follow Google's Open Knowledge Format (OKF), read at v0.2: a folder of Markdown files with YAML front matter, standard Markdown links, optional `index.md` (navigation) and `log.md` (history) at any level. The same folder opens as an Obsidian vault.

What OKF requires and what we use from it:

| OKF rule (v0.2) | Use here |
|---|---|
| Every non-reserved `.md` has front matter with a non-empty `type` | `type: Matter`, `type: Entity`, `type: Profile` |
| Recommended `title`, `description` (one sentence), `tags` | Used on every note; `description` feeds the index |
| `index.md` and `log.md` are reserved names at any level | Generated index per level; a matter's History moves to its `log.md` |
| `log.md`: `## YYYY-MM-DD` headings, newest first, bullets | Same as today's History, reversed order |
| Links are standard Markdown, bundle-absolute or relative | Links to the filed PDFs and to related matters; no `[[wikilinks]]` |
| Unknown front-matter keys are allowed and must be preserved | Our matter fields below |
| `verified: {by, at}` with `human:<id>` actors | Records who confirmed a closure and when |

Two points to be aware of:

- **OKF's own `status` means something else** (`draft`, `stable`, `deprecated`: the state of the document). The matter's state therefore gets its own key, `matter_status`.
- **OKF says nothing about tasks, sensitivity or personal data.** The matter fields are our addition. OKF has no namespacing rule for extra keys.

OKF is young: the blog announced v0.1 in June 2026, the linked spec is v0.2, and a v0.3 exists in a new repository that was not read. We follow the stable core (front matter with `type`, `index.md`, `log.md`, Markdown links) and nothing that changed between versions.

### Matter note

`Entities/<Entity>/Matters/<Matter>/notes.md`:

```markdown
---
type: Matter
title: Die Hausärzte
description: Doctor's invoice of 2026-08-27, now with ASZ Inkasso.
entity: Eugen Martin
matter_status: open            # open | waiting | closed | info
next_action: Pay 229,58 EUR to PVS Suedwest
turn: user                     # user | assistant | other
due: 2026-11-23
amount: 229.58
payment: unpaid                # unpaid | prepared | paid | none
question: "Pay now, or check for a newer letter first?"
checked: 2026-12-23
tags: [bill, collection]
---
# Die Hausärzte

## Contact and references
Invoice 68-3147-006922, PVS Suedwest GmbH, IBAN …

## Facts
Short, dated facts that stay true (contract terms, decisions, what was agreed).
```

History goes to `log.md` in the same folder, newest first, each entry linking the filed document.

Field rules:

- `matter_status`: `open` (something to do), `waiting` (the other party's turn, with `due` as the follow-up date), `closed` (done, with evidence), `info` (documents only, never had an action).
- `question` holds the one thing the user must answer. Empty means nothing is asked. This is what fills the decision queue.
- `checked` is the date the fields were last verified against mail, scans or the bank. A brief can flag open matters not checked recently.
- A matter with several open items (a liquidation) keeps one summary in the fields and a task list in the body; only the most urgent item goes into `next_action` and `due`.

### Where knowledge lives

| Kind | Place |
|---|---|
| Documents | Matter folder, as today |
| Facts about a matter | `notes.md` body |
| What happened, in order | `log.md` |
| What is open | Front matter of `notes.md` |
| Who the entity is | `Entities/<Entity>/profile.md` (`type: Profile`) |
| User preferences across entities | `preferences.md` at the top |
| Overview | Generated: `index.md` at the top and per entity |
| Inbox progress | `inbox-state.md`, as today |

## 4. Tools

| Tool | What it does |
|---|---|
| `matters_overview` | Scans all matter notes, returns open and waiting matters sorted by due date, the list of questions, and notes with missing or invalid fields. Can write `index.md`. |
| `matter_update` | Sets single front-matter fields and appends a `log.md` entry in one call. Replaces whole-file writes for state, so two sessions no longer overwrite each other. |
| `matter_close` | Sets `closed` only with evidence: a bank transaction id, a document, or `verified: human:<user>`. |
| `notes_read` / `notes_edit` / `notes_write` | For the body text; `notes_edit` changes single passages. |

The existing payment tools already know whether a bill is paid; `payment_check` would update the matter's `payment` field directly.

## 5. Sessions

```
Front desk            the one session the user talks to
├── <Matter>          only for matters with real work; archived when closed
└── …
Routines (no sessions): inbox run (mail, scans), bill check, daily brief
Development           separate, outside the admin tree
```

- **Front desk.** Starts every turn from `matters_overview`, not from its transcript. Handles small things itself (a bill, a question, filing a scan). It can be replaced by a new session at any time.
- **Work sessions.** Started directly by the front desk for a matter that needs several steps (Heimstaden, a liquidation, a Widerspruch). Brief: the matter folder. They write through `matter_update` and are archived when the matter closes or goes quiet.
- **No Entities, entity or Inboxes sessions.** Their knowledge is `entities.md`, the profiles and the index.
- **Inboxes as a routine.** The `mail-inbox` and `scan-inbox` skills run from the front desk on request, or on a schedule, using workers for reading. They file documents, create or update matters, and leave questions in the fields.
- **Answering.** The user answers in the front desk. If a work session exists for that matter, the front desk writes the answer to the matter's log and notifies that session; the file, not the message, is the record.

## 6. Interaction

**Brief** (on request, optionally one scheduled run each morning), built from `matters_overview`:

1. Urgent: overdue or due within 3 days
2. To pay: all unpaid bills in one list, with one approval round for GiroCodes
3. Your decisions: every `question`, numbered, answerable in one reply ("1 yes, 2 later, 3 no")
4. Waiting on others: with the follow-up date
5. New since last time: what the inbox run filed

It says nothing when nothing changed.

**Obsidian (optional).** The Drive folder opens as a vault. A Bases view over `type: Matter` gives a table of open matters by due date without any assistant running. The assistant works the same without Obsidian.

## 7. Migration

1. **Tools and format.** Build `matters_overview`, `matter_update`, `matter_close`; update the skills. Old notes without front matter keep working (reported as "not migrated").
2. **Convert the notes.** One run over the 44 notes: derive the fields from each Status section, move History to `log.md`, show the resulting table to the user for correction before writing. Each old session first writes what it knows into its note (the existing hand-off procedure).
3. **Switch sessions.** Start the front desk, verify the overview against the old sessions' open questions, then archive the tree. Archiving is reversible.
4. **Routines and brief.** Inbox run and brief on request first; scheduling after a week of use.
5. **Other users.** Setup check creates the new format from the start; a migration step converts existing notes on update.

## 8. Open decisions

| Decision | Recommendation |
|---|---|
| Fields in each note, or one central register file | Fields in each note with a generated index: one copy |
| History in `notes.md` or in `log.md` | `log.md`: keeps the note short and follows OKF |
| Key name for the matter state | `matter_status`, because OKF uses `status` for the document |
| Where the user answers | Front desk only; work sessions for long matters |
| Brief cadence | On request plus one morning run |
| Todos in an external app (Todoist, Google Tasks) | No: a second copy of state |
| Language of field values | English keys and values; free text in the user's language |
| Track OKF versions | Follow the stable core only; re-check when v1.0 appears |

## 9. Sources

- Open Knowledge Format spec v0.2: https://raw.githubusercontent.com/GoogleCloudPlatform/knowledge-catalog/main/okf/SPEC.md
- Google Cloud blog on OKF: https://cloud.google.com/blog/products/data-analytics/how-the-open-knowledge-format-can-improve-data-sharing
- Anthropic, Effective context engineering for AI agents: https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents
- Anthropic, Effective harnesses for long-running agents: https://www.anthropic.com/engineering/effective-harnesses-for-long-running-agents
- Anthropic, How we built our multi-agent research system: https://www.anthropic.com/engineering/multi-agent-research-system
- Cognition, Don't Build Multi-Agents: https://cognition.com/blog/dont-build-multi-agents
- 12-factor agents: https://github.com/humanlayer/12-factor-agents
- Beads: https://github.com/steveyegge/beads
- R. de Knijf, My AI secretary: https://deknijf.com/posts/my-ai-secretary/
- G. Litt, Stevens: https://www.geoffreylitt.com/2025/04/12/how-i-made-a-useful-ai-assistant-with-one-sqlite-table-and-a-handful-of-cron-jobs
- OpenClaw memory: https://docs.openclaw.ai/concepts/memory
- LangChain, ambient agents and Agent Inbox: https://www.langchain.com/blog/introducing-ambient-agents
- Obsidian Bases: https://obsidian.md/changelog/2025-05-21-desktop-v1.9.0

Evidence for the personal-assistant designs is single-author self-report; none of the sources measured one design against another.
