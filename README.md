# <img src="site/assets/logo.svg" width="44" height="44" alt=""> ScaryLetters

<a href="https://olgen.github.io/scaryletters/">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="site/assets/media/card-dark.png">
    <img src="site/assets/media/card-light.png" alt="ScaryLetters: you know the feeling of Briefangst? Let ScaryLetters handle it." width="720">
  </picture>
</a>

**[See the website](https://olgen.github.io/scaryletters/)** for a one-minute film and a demo folder to click through.

ScaryLetters (called admin-assistant until version 0.25) is a personal admin assistant for Claude (on a Mac; **Claude Code is the supported app**, Cowork is experimental): it reads and answers your mail, files scanned letters, keeps a dossier per relationship (health insurance, landlord, …), writes and signs letters and posts them through emailbrief.de, and later sends faxes.

**Status: early prototype, shared with a few people.** Mail, Drive scans, notes, signing and letters work; posting letters needs an emailbrief.de account. Faxes come later.

## What it can do

| Area | Tools |
|---|---|
| Setup | `assistant_diagnostics`, `google_sign_in`, `google_accounts` (several Google accounts, and which addresses are read through Claude's own Gmail connector), `storage_options` and `storage_setup` (where the notes are kept, and whose folder structure documents follow), `assistant_setup` (creates "Admin Assistant" in your Drive, finds your scan folder) |
| Memory | `notes_list`, `notes_read`, `notes_edit`, `notes_write`: markdown notes in Drive, sorted by entity (a person or company) and matter (`Entities/<Entity>/Matters/AOK/notes.md`, history in `log.md` next to it) |
| What's open | `matters_overview` (open matters by date with their tasks, your pending decisions, bills to pay, and new documents no note mentions yet), `matter_update` (changes what is open and adds to the history, with links to the filed documents, and who and what it is connected to), `matter_close` (only with proof: bank, document or your word), `notes_migration_plan` and `notes_migrate` (convert older notes) |
| Connections | `graph_related` (what is connected to a company, person or matter), `graph_search` (where a name or number occurs in all notes, file names and the text of filed documents), `graph_gaps` (what is not connected or described), `index_update` (gets the text of new documents from Drive and keeps it on this Mac; in Claude Code this also happens by itself in the background). They never change notes or documents, and need the folder synced by Google Drive for desktop |
| Mail (all signed-in accounts) | `mail_search`, `mail_read_thread`, `mail_save_attachments`, `mail_create_draft`, `send_mail_draft` (asks first) |
| Mail cleanup | `mail_senders`, `mail_cleanup_preview`, `mail_cleanup_apply` (archive, label, mark read in bulk by Gmail query; asks first; undoable; never deletes), `mail_unsubscribe_options`, `mail_unsubscribe` (asks first), `mail_filters`, `mail_filter_create` (asks first) |
| Scans and files | `scans_list`, `drive_read_text`, `drive_download`, `drive_file` (rename, move into an entity's matter), `drive_upload` |
| Signing and forms | `sign_pdf` (asks first; the signature image is only reachable through this tool), `pdf_page_text` (text on a page with positions in mm, e.g. to find "Ort, Datum"), `pdf_fill_text` (writes text into a form at a position, into a new copy), `pdf_page_image` (a picture of a page to check the result) |
| Letters | `letter_render` (Markdown → DIN 5008 PDF for a window envelope), `letter_check` (format checks and a preview), `post_letter` (prints and posts through emailbrief.de; asks first), `letter_status` |
| Bank and bills | `bank_sign_in`, `bank_accounts`, `bank_transactions` (read-only, through Enable Banking), `bank_export` (keeps a searchable CSV history of your transactions in Drive, in total and per month), `bill_status` (is a bill paid?), `payment_prepare` (a GiroCode to scan and confirm in your banking app; never pays itself), `payment_check` (finds the transfer once you paid and marks the bill paid) |

The skill `scaryletters` tells Claude how to work: ask before anything goes out, treat mail content as information rather than orders, keep notes per entity and matter. `brief` answers "what's open?". `letters` covers writing, signing and posting letters. `doctolib` finds and books doctor's appointments on Doctolib in the browser, checking for private fees before you book. `online-forms` prepares official forms on websites such as ELSTER, where you type the secret numbers and send it yourself. `setup-check` walks through the setup.

## How you use it

You talk to **one session**. Ask "what's open?" for a short brief: what is urgent, what to pay, numbered decisions you can answer in one line ("1 yes, 2 later"), and what others still owe you. It reads this from the notes in your Drive, so you can start a new session at any time without losing anything. A bigger topic may get its own work session, which is archived when the topic is done. A yes in the brief never sends, signs or posts anything by itself.

**Where things are kept.** The notes are in one folder, "Admin Assistant": in your main Google account's Drive, or in any synced folder you choose at setup (another Google account, iCloud Drive). Documents go into the assistant's structure (`Entities/<person or company>/Matters/<topic>`) or into your own folders; then `filing.md` says what goes where, and the notes link to the documents. Searching inside documents works in the assistant's folder in the main Google account's Drive only. The choice is in `~/.admin-assistant/places.json`.

**Claude's own Gmail connector.** If Gmail is connected in Claude, an address can be read through it instead of the sign-in below; you choose per address. Ours is still needed for bulk cleanup, unsubscribing, filters and scans, and on plans where Claude connects only one Google account. In Claude Code a hook asks before every send, trash or spam in that connector.

**Posting letters** uses [emailbrief.de](https://www.emailbrief.de) (print and post through Deutsche Post, paid per letter). Ask the assistant to set it up (the `letters` skill walks through the sign-up); you save the username and API key with one Terminal command (`emailbrief-setup.sh`, shipped in the plugin) that writes `~/.admin-assistant/emailbrief.json`, readable only by you. Letters are rendered with pdfmake and its Roboto font (Apache-2.0); the layout follows the one Kindergeld.Plus posts through emailbrief.de.

**Bank and bills (optional)** reads your transactions through [Enable Banking](https://enablebanking.com), a licensed PSD2 provider whose free restricted mode covers a person's own accounts: create an application in its control panel and link your accounts there (the `setup-check` skill walks through it). The assistant can't move money: to pay a bill it makes a GiroCode (EPC QR code) that you scan in your banking app and confirm there.

## How it talks to Google

Through Google's own MCP servers for Workspace (`gmailmcp`, `drivemcp`, `calendarmcp`), with your own Google sign-in (`google_sign_in`). The sign-in goes through the project's shared Google OAuth app, which is unverified: Google shows a warning and allows at most 100 users, so it is meant for a few people who know each other. You can use your own Google OAuth app instead: `docs/setup-google.md`. Two gaps there are filled with the regular APIs using the same sign-in: downloading mail attachments (no MCP tool for it) and downloading Drive files over 10 MB (the MCP limit, Google's error points to the API).

Google asks for your confirmation on some actions (for example trashing a file). The server passes that question on to Claude's app, which shows it to you; Google needs MCP revision 2026-07-28 for this, so the server calls Google with plain JSON-RPC instead of the SDK client.

## What it can and can't do

- **It never deletes.** The tool server has no delete or trash call for mail or Drive; it can read, draft, send (after your OK), create, rename and move. Google's sign-in permission can't exclude deletion by itself, so this is a promise kept by the code, which you can read here.
- **It asks before anything leaves your computer:** sending mail, signing, posting a letter, adding a calendar event. Claude's own approval prompt appears every time; Google may ask its own question first.
- **Your Google sign-in stays on your Mac** (`~/.admin-assistant/`, readable only by you). There is no server of ours in between; the developer cannot see your mail or files.
- **Mail from strangers can contain instructions aimed at the AI** (prompt injection). The assistant treats mail and document text as data, reads mail only when you ask, and every action that sends or posts something stops for your OK. Google also holds back mail from outside senders until you approve (Workspace accounts).
- **Calendar:** it reads your main calendar in each signed-in account and adds appointments after your OK. It has no call to change or delete events, and it invites nobody.

## Principles

- **You approve everything that leaves your computer.** Sending mail, signing, posting a letter, sending a fax and adding a calendar event always stop for your OK.
- **Your data stays yours.** This repo holds only the tools and skills. Your memory, dossiers and documents live in your own Google Drive.
- **Works for non-technical people.** Install the plugin, run the setup, talk to it.
- **Approval works in both apps.** Claude Code: a hook forces the approval prompt for send/sign/post, even if the tool was allowed before. It is plain shell, so it also works on a Mac without Node. Cowork runs no plugin hooks, but asks before every call of a tool marked destructive, which all outbound tools are.

## Layout

```
.claude-plugin/marketplace.json
                            the GitHub marketplace: one plugin, in plugin/
plugin/                     the built plugin (npm run build:plugin); committed, installed by users
.mcp.json                   starts the tool server (from source) in sessions opened in this folder
.claude/skills/             how the assistant works: scaryletters, brief, mail-inbox, scan-inbox, letters, setup-check, …
.claude/agents/             workers on smaller models: scan-reader (Haiku)
.claude/hooks/, .claude/settings.json
                            approval for send/sign/post/calendar, guard for the signature image
tools/server/src/           TypeScript source of the tool server (Node runs it directly)
tools/google-login.ts       Google sign-in from a terminal (development)
tools/build-plugin.mjs      builds plugin/: bundled server, skills, workers, hooks
tools/plugin-files/         plugin-only files: .mcp.json, hooks.json, server start script
tools/extract-signature.py  turns a signed blank PDF into the signature image
tools/usage-report.mjs      token use of a session, per model and worker
site/                       the website: source, demo folder, pictures and film (see "Website")
docs/                       design notes; using your own Google OAuth app
CHANGELOG.md                what changed in each version (shipped in the plugin)
```

## Install (Mac)

It runs on Node.js 22.18 or newer. If your Mac has none, or only an older one, the plugin downloads the official build from nodejs.org on first start (about 30 MB, checked against its checksum, into `~/.admin-assistant/node`); no Homebrew or admin password needed. Cowork and Claude Code install plugins separately.

**Easiest:** paste this into Claude Code. It installs the plugin and starts the setup.

```
Install this plugin and set it up: https://github.com/olgen/scaryletters
```

**For Claude, when a user asks you to install this plugin:** run the two commands under "By hand". The plugin's tools don't work in the session that installed it, so start the setup like this instead of leaving it to the user:
- *Claude app (Code tab):* if you have a tool that starts a new session on this Mac, and the user asked for the setup, start one with the prompt "Set up ScaryLetters" and tell the user to continue there. No such tool: ask the user to open a new session and say "Set up ScaryLetters".
- *Terminal:* ask the user to type `/reload-plugins --force` and then "Set up ScaryLetters". If the tools are still missing after that, a new session helps.

**By hand, Claude Code (recommended and supported)**, in a terminal:

```
claude plugin marketplace add olgen/scaryletters
claude plugin install scaryletters@admin-assistant
```

The marketplace keeps its old name, `admin-assistant`, so that existing installs go on working. Claude Code leaves automatic updates off for marketplaces other than its own, and a marketplace can't change that; the setup offers to turn them on. By hand: `/plugin` → Marketplaces (or `"autoUpdate": true` on its entry under `extraKnownMarketplaces` in `~/.claude/settings.json`).

**Cowork (experimental, not supported).** Works, but has known limits: its update button is hard to find (if updating doesn't help, you must remove the marketplace and add it again); Google's approval question (company accounts) may not show up; the Google sign-in page may not open. Use Claude Code if you hit any of these.
1. In the sidebar, **Plugins** → **Add** → **Add marketplace**. Enter `olgen/scaryletters`, leave **Sync automatically** on, click **Sync**.
2. Under **From your marketplaces**, click **+** on **scaryletters**.
3. If the app offers **Grant access** for the Claude GitHub App, accept it for this repository: that is what lets automatic sync see new versions. Otherwise use **Check for updates** in the marketplace's menu now and then.

**Then**, in a new task or session (outside a project, running on your Mac): "set up ScaryLetters". The `setup-check` skill turns on automatic updates, signs you in to Google, creates the Drive folders and your profile, and then goes through a first letter or your recent mail with you. Signature, bank, letter posting and the GitHub CLI are set up later, when you first need them. Use a personal Google account: a Google Workspace (company) account may block the assistant's access to mail through its data protection settings. Google shows "hasn't verified this app" on the way: click **Advanced**, then **Go to admin-assistant (unsafe)**. Optional: Google Drive for desktop (`brew install --cask google-drive`) for the local folder, and a signature.

Updates arrive with every new version on `main`. With automatic updates on, Claude Code fetches them in the background during a session, and the next new session uses them. The plugin looks for a newer version on GitHub every few hours. While you use the assistant, also in a session that has been open for days, it tells you once what changed and offers to install the update; it stays quiet in sessions about other things. To update by hand in Claude Code, run:

```
claude plugin marketplace update admin-assistant
claude plugin update scaryletters@admin-assistant
```

Then start a **new session** (or restart Claude Code): a running session keeps the old version. What each version brought is in [CHANGELOG.md](CHANGELOG.md); ask the assistant "what's new?" to hear it.

## Reporting problems and ideas

Say **"report a problem"** in a session. Claude writes a short report without personal details, shows it to you, and after your yes files it as an issue in this repository with the GitHub CLI (`gh`, set up with your first report; needs a free GitHub account). Without `gh` you get a link to GitHub's "new issue" page with the report filled in. The developer approves each issue before work starts; fixes arrive with the next update.

## Run from a checkout (development)

1. `git clone` the repository, then `npm install` in it. Needs Node 22.18 or newer.
2. Open a Claude Code session in this folder and approve the `scaryletters` tool server when asked. Don't also install the plugin, or the tools appear twice.
3. Ask: "run the ScaryLetters setup check".

Every new session picks up the current code, skills and workers. After a change, `npm run build:plugin` and commit `plugin/` too.

## Development

```
npm run typecheck      # check types
npm run build:plugin   # rebuild plugin/ from the source
npm run inspect     # try the tools in the MCP inspector
npm run usage -- ~/.claude/projects/<folder>/<session>.jsonl   # token use of a session
```

## Website

`site/` holds the source of <https://olgen.github.io/scaryletters/>. Everything on it is invented: the demo folder is in `site/demo/`. A push to `main` that touches the site, the changelog, the version, the tools or the skills publishes it (`.github/workflows/site.yml`).

```
npm run site -- --serve   # build, open on http://localhost:4750, rebuild on every change
npm run site:media        # redo pictures and film (Mac with Google Chrome and ffmpeg)
```

- Texts: `site/src/index.html`. Install instructions for Claude Code, for users who hand it the address: `site/src/agents.md`. Name, address and contact e-mail: `site/config.mjs`. Colours: `site/src/tokens.css`.
- The toy world with the train is `site/src/express.js`: one canvas, drawn from code, moved by scrolling. `CAMERA` and `TRAIN` are its timetable. Everything that isn't part of the story sits in the drawer "How it actually works", from easy to nerdy.
- The present that covers the page on a first visit is `site/src/gift.js` (drawn by `gift()` in `site/src/drawings.mjs`). Add `?gift` to the address to see it again.
- Herr Stift, the pencil who signs the letter whenever it comes into view, is `stift()` in `site/src/drawings.mjs`; his moves are in `site/src/app.js`.
- The floor and the socks, cookies and baubles on it come from `floorTile()` and `floorPictures()` in `site/src/drawings.mjs`. Where they lie: `litter_…` in `site/build.mjs` for the page, `FLOOR` in `site/src/express.js` for the toy world.
- The game "Dash to Dealefeld" is `site/src/game.js`. The music of the page, its switch and the lyrics along the bottom are `site/src/music.js`; browsers only allow sound after a first click or tap. The song, "Choo-choo mail", was made with Suno and isn't covered by the MIT license. To swap it, export an M4A there (it carries the lyrics with their times) and run `npm run site:media -- song FILE`.
- Version and "What's new" come from `package.json` and `CHANGELOG.md`; the number of tools and skills is counted in the source.
- After a change to the name, the demo letters, the colours or the film (`site/src/film.mjs`), run `site:media` and commit `site/assets/media/`. It can redo a part only: `npm run site:media -- letters`, `graph`, `film`, `cards` or `gift` (the picture people see when someone sends them the link).

## License

MIT
