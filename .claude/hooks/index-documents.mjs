// SessionStart, Stop and SessionEnd hook: documents added to the assistant folder
// get indexed. The work happens in a process of its own, so nobody waits for it and it
// outlives the session (a SessionEnd hook has 1.5 seconds). Silent: `npm run check:index`
// and the assistant's overview say what is missing.
import { spawn } from "node:child_process";
import { existsSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const PAUSE = 2 * 60_000;

let raw = "";
process.stdin.on("data", (chunk) => (raw += chunk));
process.stdin.on("end", () => {
  try {
    const dir = join(process.env.ADMIN_ASSISTANT_STATE_DIR ?? join(homedir(), ".admin-assistant"), "text");
    if (!existsSync(join(dir, "text.db"))) return; // the text store isn't in use
    let event;
    try {
      event = JSON.parse(raw).hook_event_name;
    } catch {}
    // Not after every single answer; always at the end.
    const mark = join(dir, "last-start");
    if (event !== "SessionEnd" && existsSync(mark) && Date.now() - statSync(mark).mtimeMs < PAUSE) return;
    writeFileSync(mark, "");

    const here = dirname(fileURLToPath(import.meta.url));
    const bundled = join(here, "..", "server", "index.mjs"); // in the plugin
    const server = existsSync(bundled) ? bundled : join(here, "..", "..", "tools", "server", "src", "index.ts");
    spawn(process.execPath, [server, "index-documents"], { detached: true, stdio: "ignore" }).on("error", () => {}).unref();
  } catch {
    // Never get in the way of the session.
  }
});
