// The approval prompt hangs on tool names: if the tool server or the plugin is renamed
// and the matchers are not, sending, signing and posting would go through without it.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const root = join(import.meta.dirname, "../../..");
const json = (p: string) => JSON.parse(readFileSync(join(root, p), "utf8"));
const src = join(root, "tools/server/src");
const code = readdirSync(src).map((f) => readFileSync(join(src, f), "utf8")).join("\n");
const tools = [...code.matchAll(/registerTool\(\s*"([a-z_]+)"/g)].map((m) => m[1]);

const OUTBOUND = ["send_mail_draft", "send_issue_report", "sign_pdf", "post_letter", "calendar_create_event", "mail_cleanup_apply", "mail_unsubscribe", "mail_filter_create"];

const serverOf = (p: string) => Object.keys(json(p).mcpServers)[0];
const plugin = json(".claude-plugin/marketplace.json").plugins[0].name;
const cases = [
  { name: "plugin", hooks: "tools/plugin-files/hooks/hooks.json", prefix: `mcp__plugin_${plugin}_${serverOf("tools/plugin-files/.mcp.json")}__` },
  { name: "checkout", hooks: ".claude/settings.json", prefix: `mcp__${serverOf(".mcp.json")}__` },
];

for (const c of cases) {
  test(`${c.name}: every outbound tool stops for approval, others don't`, () => {
    const matcher = json(c.hooks).hooks.PreToolUse.find((h: any) => h.hooks[0].command.includes("require-approval")).matcher;
    const asks = tools.filter((t) => new RegExp(`^(?:${matcher})$`).test(c.prefix + t));
    assert.deepEqual(asks.sort(), [...OUTBOUND].sort());
  });
}

test("the old plugin name leads to the current one", () => {
  assert.equal(json(".claude-plugin/marketplace.json").renames["admin-assistant"], plugin);
});

// A hook that can't start stops nothing: the approval and the signature guard must run
// on a Mac without Node, so only /bin and /usr/bin are on the PATH here.
const hook = (name: string, input: unknown) => {
  const out = execFileSync("/bin/sh", [join(root, ".claude/hooks", name)], { input: JSON.stringify(input), encoding: "utf8", env: { PATH: "/usr/bin:/bin" } });
  return out ? JSON.parse(out).hookSpecificOutput : null;
};

for (const c of cases) {
  test(`${c.name}: approval and signature guard don't need Node`, () => {
    const commands = json(c.hooks).hooks.PreToolUse.flatMap((h: any) => h.hooks.map((x: any) => x.command));
    assert.equal(commands.length, 2);
    for (const command of commands) assert.match(command, /^\/bin\/sh "[^"]+\.sh"$/);
  });
}

test("the approval hook asks, whatever the input", () => {
  const out = hook("require-approval.sh", { tool_name: "mcp__x__send_mail_draft", tool_input: { text: 'a "quote" \\ and\nä line' } });
  assert.equal(out.permissionDecision, "ask");
  assert.match(out.permissionDecisionReason, /mcp__x__send_mail_draft/);
  assert.equal(hook("require-approval.sh", "").permissionDecision, "ask");
});

// Sample paths are put together from parts: the guard also reads commands that edit this file.
test("the signature guard blocks the image and nothing else", () => {
  const dir = ".admin-assistant";
  const bash = (command: string) => hook("guard-signature.sh", { tool_name: "Bash", tool_input: { command } });
  assert.equal(bash(`cp "/Users/a/${dir}/signature.png" .`).permissionDecision, "deny");
  assert.equal(bash(`open ~/${dir.toUpperCase()}//Signature.png`).permissionDecision, "deny");
  assert.equal(bash(`ls ~/${dir}/files`), null);
});
