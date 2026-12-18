# admin-assistant

A personal admin assistant for Claude (Claude Code and Cowork): it reads and answers your mail, files scanned letters, keeps a dossier per relationship (health insurance, landlord, …), produces and signs PDFs, and later posts letters and sends faxes.

**Status: early prototype.** Right now the plugin only contains test tools that check the setup works.

## Principles

- **You approve everything that leaves your computer.** Sending mail, signing, posting a letter and sending a fax always stop for your OK.
- **Your data stays yours.** This repo holds only the tools and skills. Your memory, dossiers and documents live in your own Google Drive.
- **Works for non-technical people.** Install the plugin, run the setup, talk to it.

## Layout

```
.claude-plugin/marketplace.json   makes this repo installable as a plugin marketplace
plugins/admin-assistant/          the plugin: skills, hooks, bundled tool server
tools/server/src/                 TypeScript source of the tool server
```

## Install (developer preview)

In Claude Code:

```
/plugin marketplace add olgen/admin-assistant
/plugin install admin-assistant@admin-assistant
```

Then ask Claude: "run the admin assistant setup check".

## Development

```
npm install
npm run build     # bundles the tool server into plugins/admin-assistant/server/index.mjs
```

The bundled server is committed, so installing the plugin needs no build step.

## License

MIT
