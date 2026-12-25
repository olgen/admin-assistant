// Hook, built into plugin/hooks/update-notice.mjs (not used in a checkout, which updates
// with git). SessionStart: look on GitHub for a newer version, in the background.
// PostToolUse of our tools: the same if the last look is hours old, and add the update
// notice if there is something to tell.
import { spawn } from "node:child_process";
import { mkdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { cachedUpdate, checkForUpdate } from "./changelog.ts";
import { STATE_DIR } from "./store.ts";
import { updateNotice } from "./update-notice.ts";

const RETRY_MS = 15 * 60_000;

/** Look in a process of its own, so nobody waits for the network; offline, not after every call. */
function refresh() {
  const cached = cachedUpdate();
  if (cached && !cached.stale) return;
  const mark = join(STATE_DIR, "update-try");
  try {
    if (Date.now() - statSync(mark).mtimeMs < RETRY_MS) return;
  } catch {
    // Never tried.
  }
  mkdirSync(STATE_DIR, { recursive: true, mode: 0o700 });
  writeFileSync(mark, "");
  spawn(process.execPath, [fileURLToPath(import.meta.url), "check"], { detached: true, stdio: "ignore" }).on("error", () => {}).unref();
}

if (process.argv[2] === "check") {
  await checkForUpdate();
} else {
  try {
    let raw = "";
    for await (const chunk of process.stdin) raw += chunk;
    const input = JSON.parse(raw);
    refresh();
    // A worker would swallow the notice: it belongs in the session the user reads.
    if (input.hook_event_name === "PostToolUse" && !input.agent_id) {
      const additionalContext = updateNotice(process.env.ADMIN_ASSISTANT_VERSION!);
      if (additionalContext) process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: "PostToolUse", additionalContext } }));
    }
  } catch {
    // Never get in the way of the session.
  }
}
