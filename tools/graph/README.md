# Graph index (prototype)

A searchable graph of what the assistant keeps: entities, matters, organisations, people, documents, and how they are connected. Three assistant tools read it (`tools/server/src/graph-tools.ts`), each on a freshly built index:

- `graph_related`: what is connected to a name, up to 4 steps away
- `graph_search`: where a name or number occurs in notes, file names and the text of documents
- `graph_gaps`: what is not connected or described

The page and the commands below are for development and are not part of the plugin.

```bash
npm run graph -- serve
```

opens it at http://localhost:4747 (`-- serve --demo` shows invented sample data, for showing it to others). `npm run graph` lists the other commands (`open-bills`, `open-todos`, `related "<name>" 3`, `gaps`, `search`, `sql`); `--json` gives JSON.

Where this is going (document text, relations in the notes, indexing when something is filed): `docs/design-indexing.md`.

## How it works

- **The files stay the source.** `build.ts` reads the synced "Admin Assistant" folder and writes `~/.admin-assistant/graph/graph.db` (SQLite) from scratch, in well under a second. It never writes to the notes. The index is not in Drive, because a synced database file can get damaged.
- **Documents** are in the graph by name, date, size and folder. Their text is kept in a store of its own (`tools/server/src/text-store.ts`, `~/.admin-assistant/text/text.db`), because getting it is slow: `npm run graph -- texts 100` or the tool `index_update` gets what is missing. New documents are indexed by a hook (`.claude/hooks/index-documents.mjs`); `npm run check:index` lists what is not indexed and fails if there is something.
- **Relations** come from several places, and each connection says which (`origin`) and how sure it is (`status`):

| Origin | Example | Status |
|---|---|---|
| `folder` | a matter's documents | fact |
| `link` | a path or link in a note | fact |
| `front matter` | `x-aa-relations` in a matter, profile or `Parties/` note (types: `tools/server/src/relations.ts`) | stated, proposed or confirmed |
| `proposal` | `~/.admin-assistant/graph/relations.yaml`: waiting for the user's answer, which goes into the note (on the page, or `proposals`, `yes 1-6`, `no 7`) | proposed |
| `number` | two matters carry the same meter number | found |
| `filename` | "2029-12-18 Stadtstrom Mahnung.pdf" is from Stadtstrom | found |
| `text` | a name occurs in a note | found |

- **Todos** are a matter's `next_action` and `question` plus unticked `- [ ]` lines. Lines under "Status before migration" and in closed matters don't count as open; they are in `old_todos`.
- **`related`** shows the user's own entities but does not go through them, because everything hangs on them. `--through-entities` does.
- **Named documents:** a document counts as named if a link or path leads to it, or if its file name occurs in a note, a log or an `index.md` kept by hand (Expenses). A name that is only a part of a longer file name doesn't count, and one that several documents share counts only in notes in the document's folder or above. `matters_overview` uses this for documents that are not recorded yet (`tools/server/src/not-recorded.ts`).
- **Gaps:** notes without relations, documents no note speaks of, matters without a note, broken references, files outside the entities, and bills whose note and payment record differ.

The page listens on this Mac only. The files: `extract.ts` (reading texts), `relations.ts` (relations waiting for an answer), `build.ts` (the index and its tables), `live.ts` (where the user's own data is), `sqlite.ts`, `queries.ts`, `server.ts`, `ui.html`, `demo.ts` (sample data, also used by the tests).
