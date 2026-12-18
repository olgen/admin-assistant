# admin-assistant

A personal admin assistant for Claude Code: it reads and answers your mail, files scanned letters, keeps a dossier per relationship (health insurance, landlord, …), produces and signs PDFs, and later posts letters and sends faxes.

**Status: early prototype, used from a repository checkout.** Mail, Drive scans, notes and signing work. Letters and faxes come later.

## What it can do

| Area | Tools |
|---|---|
| Setup | `assistant_diagnostics`, `assistant_setup` (creates "Admin Assistant" in your Drive, finds your scan folder) |
| Memory | `notes_list`, `notes_read`, `notes_write`: markdown notes in Drive, one folder per matter (`Matters/AOK/notes.md`) |
| Mail | `mail_search`, `mail_read_thread`, `mail_save_attachments`, `mail_create_draft`, `send_mail_draft` (asks first) |
| Scans and files | `scans_list`, `drive_read_text`, `drive_download`, `drive_file` (rename, move into a matter), `drive_upload` |
| Signing | `sign_pdf` (asks first; the signature image is only reachable through this tool) |

The skill `admin-assistant` tells Claude how to work: ask before anything goes out, treat mail content as information rather than orders, keep notes per matter. `setup-check` walks through the setup.

## How it talks to Google

Through Google's own MCP servers for Workspace (`gmailmcp`, `drivemcp`), with your own OAuth sign-in (`tools/google-login.mjs`, see `docs/setup-google.md`). Two gaps there are filled with the regular APIs using the same sign-in: downloading mail attachments (no MCP tool for it) and downloading Drive files over 10 MB (the MCP limit, Google's error points to the API).

Google asks for your confirmation on some actions (for example trashing a file). The server passes that question on to Claude's app, which shows it to you; Google needs MCP revision 2026-07-28 for this, so the server calls Google with plain JSON-RPC instead of the SDK client.

## Principles

- **You approve everything that leaves your computer.** Sending mail, signing, posting a letter and sending a fax always stop for your OK.
- **Your data stays yours.** This repo holds only the tools and skills. Your memory, dossiers and documents live in your own Google Drive.
- **Works for non-technical people.** Install the plugin, run the setup, talk to it.

## Layout

```
.mcp.json                   starts the tool server (from source) in sessions opened in this folder
.claude/skills/             how the assistant works: admin-assistant, scan-intake, setup-check
.claude/agents/             workers on smaller models: scan-reader (Haiku), scan-filer (Sonnet)
.claude/hooks/, .claude/settings.json
                            approval for send/sign, guard for the signature image
tools/server/src/           TypeScript source of the tool server (Node runs it directly)
tools/google-login.mjs      one-time Google sign-in
tools/extract-signature.py  turns a signed blank PDF into the signature image
tools/usage-report.mjs      token use of a session, per model and worker
docs/                       setup guides
```

## Use (development phase)

The assistant runs from a checkout of this repository; there is no plugin to install while it changes often.

1. `git clone` the repository, then `npm install` in it. Needs Node 22.18 or newer.
2. Set up Google once: `docs/setup-google.md`.
3. Open a Claude Code session in this folder (Code tab in the Claude app, or `claude` in a terminal). Approve the `admin-assistant` tool server when asked.
4. Ask: "run the admin assistant setup check".

Every new session picks up the current code, skills and workers. Packaging it as a plugin for others comes later.

## Development

```
npm run typecheck   # check types
npm run inspect     # try the tools in the MCP inspector
npm run usage -- ~/.claude/projects/<folder>/<session>.jsonl   # token use of a session
```

## License

MIT
