// The approval prompt hangs on tool names: if the tool server or the plugin is renamed
// and the matchers are not, sending, signing and posting would go through without it.

import assert from "node:assert/strict";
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
