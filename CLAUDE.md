# admin-assistant

This folder is both the code of Eugen's personal admin assistant and the place where it runs.

- **Paperwork** (mail, scans, letters, signing, matters such as AOK or Heimstaden): follow the `admin-assistant` skill and use the `admin-assistant` tools. Never use other Gmail or Drive connectors for this; they belong to a work account.
- **Files:** the Drive "Admin Assistant" folder is synced to this Mac by Google Drive for desktop (`~/Library/CloudStorage/GoogleDrive-*/My Drive/Admin Assistant`). Do file work there directly and let the app sync; the `admin-assistant` skill has the rules. The Drive tools have a daily quota and a size limit.
- **Improving the assistant:** tools live in `tools/server/src/` (TypeScript, run directly by Node, no build), skills in `.claude/skills/`, workers in `.claude/agents/`, hooks in `.claude/hooks/` and `.claude/settings.json`. Changes take effect in the next new session. Check types with `npm run typecheck`. Commit with `git -c user.name="Eugen Martin"`.
- Personal data (Google sign-in, signature, downloaded files, log) lives in `~/.admin-assistant/`, never in this repository.
