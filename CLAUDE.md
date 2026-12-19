# admin-assistant

This folder is the code of a personal admin assistant for Claude. For its maintainer it is also the place where the assistant runs: sessions opened here load the tool server from source (`.mcp.json`) and the skills, workers and hooks in `.claude/`. Everyone else installs the built plugin (`plugin/`) from the GitHub marketplace.

- **Paperwork** (mail, scans, letters, signing, matters with organisations): follow the `admin-assistant` skill and use the `admin-assistant` tools. Never use other Gmail or Drive connectors for this; they belong to a work account.
- **Files:** the Drive "Admin Assistant" folder is synced to this Mac by Google Drive for desktop (`~/Library/CloudStorage/GoogleDrive-*/My Drive/Admin Assistant`). Do file work there directly and let the app sync; the `admin-assistant` skill has the rules. The Drive tools have a daily quota and a size limit.
- **Improving the assistant:** tools live in `tools/server/src/` (TypeScript, run directly by Node, no build), skills in `.claude/skills/`, workers in `.claude/agents/`, hooks in `.claude/hooks/` and `.claude/settings.json`. Changes take effect in the next new session. Check types with `npm run typecheck`.
- **Publishing:** after changing any of those, bump `version` in `package.json` (Claude's apps only offer an update when the plugin's version changes; the build writes it into `plugin.json` and the server and warns if you forgot), run `npm run build:plugin` and commit `plugin/` with the change; users get it with the next sync. Plugin-only files (its `.mcp.json`, `hooks.json`, `start.sh`) are in `tools/plugin-files/`. Cowork runs no plugin hooks: a tool that acts outside this computer must also be marked `destructiveHint: true`, so Cowork asks before every call.
- Commit with `git -c user.name="Eugen Martin"`.
- Personal data (Google sign-in, signature, downloaded files, log) lives in `~/.admin-assistant/`, never in this repository.
