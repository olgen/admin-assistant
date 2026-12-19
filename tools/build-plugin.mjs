#!/usr/bin/env node
// Build the installable plugin in plugin/ from this repository:
// - the tool server, bundled with esbuild into one file (no npm install needed
//   where the plugin runs, e.g. in Cowork);
// - skills, workers and hooks, copied from .claude/;
// - hooks.json and .mcp.json with plugin-relative paths.
//
// Usage: node tools/build-plugin.mjs   (or: npm run build:plugin)

import { build } from "esbuild";
import { cpSync, mkdirSync, rmSync, writeFileSync, readFileSync, chmodSync, readdirSync } from "node:fs";
import { join } from "node:path";

const OUT = "plugin";
const pkg = JSON.parse(readFileSync("package.json", "utf8"));

rmSync(OUT, { recursive: true, force: true });
mkdirSync(join(OUT, ".claude-plugin"), { recursive: true });

await build({
  entryPoints: ["tools/server/src/index.ts"],
  bundle: true,
  platform: "node",
  target: "node22",
  format: "esm",
  outfile: join(OUT, "server", "index.mjs"),
  banner: { js: "import{createRequire as __cr}from'module';const require=__cr(import.meta.url);" },
  logLevel: "warning",
});

cpSync(".claude/skills", join(OUT, "skills"), { recursive: true });
cpSync(".claude/agents", join(OUT, "agents"), { recursive: true });
cpSync(".claude/hooks", join(OUT, "hooks"), { recursive: true });
cpSync("tools/plugin-files", OUT, { recursive: true });

// Workers: drop the `tools:` allowlist. A plugin's tool names differ by client
// (mcp__plugin_admin-assistant_admin-assistant__x in Claude Code, with an extra
// prefix in Cowork), and a list that matches nothing stops the worker from
// starting. The allowed tools become an instruction instead.
for (const f of readdirSync(join(OUT, "agents"))) {
  const p = join(OUT, "agents", f);
  const text = readFileSync(p, "utf8");
  const m = text.match(/^tools:\s*(.+)\n/m);
  if (!m) continue;
  const names = m[1].split(",").map((t) => t.trim().replace(/^mcp__admin-assistant__/, ""));
  const rule =
    `\nUse only these admin-assistant tools: ${names.map((n) => "`" + n + "`").join(", ")}. ` +
    "Don't use any other tool, and never other mail or Drive connectors.\n";
  writeFileSync(p, text.replace(m[0], "").replace(/^(---\n[\s\S]*?\n---\n)/, `$1${rule}`));
}
chmodSync(join(OUT, "server", "start.sh"), 0o755);
chmodSync(join(OUT, "hooks", "probe.sh"), 0o755);

writeFileSync(
  join(OUT, ".claude-plugin", "plugin.json"),
  JSON.stringify(
    {
      name: "admin-assistant",
      version: pkg.version,
      description: "Personal admin assistant: mail, scans, filing, notes and signing. Every outbound action asks first.",
      author: { name: "admin-assistant contributors" },
      license: "MIT",
    },
    null,
    2,
  ) + "\n",
);

console.log(`Plugin built in ${OUT}/ (version ${pkg.version}).`);
