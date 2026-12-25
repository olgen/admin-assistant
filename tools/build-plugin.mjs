#!/usr/bin/env node
// Build the installable plugin in plugin/ from this repository:
// - the tool server, bundled with esbuild into one file (no npm install needed
//   where the plugin runs, e.g. in Cowork);
// - skills, workers and hooks, copied from .claude/;
// - hooks.json and .mcp.json with plugin-relative paths;
// - CHANGELOG.md.
//
// Usage: node tools/build-plugin.mjs   (or: npm run build:plugin)

import { build } from "esbuild";
import { cpSync, mkdirSync, rmSync, writeFileSync, readFileSync, chmodSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { execFileSync } from "node:child_process";

const OUT = "plugin";

// One version for the server and the plugin, from package.json. Claude's apps
// only offer an update when plugin.json's version changes, so bump
// package.json's version for every release.
const VERSION = JSON.parse(readFileSync("package.json", "utf8")).version;
// What's new, for users: shipped as plugin/CHANGELOG.md and inside the server,
// which reports the changes since the version the user last saw.
const CHANGELOG = readFileSync("CHANGELOG.md", "utf8");
if (!new RegExp(`^## ${VERSION.replace(/\./g, "\\.")} `, "m").test(CHANGELOG)) {
  console.warn(`Warning: CHANGELOG.md has no section for ${VERSION}. Add one ("## ${VERSION} (date)") with what users get.`);
}

// pdfmake's PDF engine (pdfkit, fontkit, linebreak) reads data files next to its
// own code at startup: readFileSync(__dirname + "/data.trie") and the like. A
// single bundled file has neither __dirname nor those files, so put each file's
// contents into the bundle in place of the read (what pdfkit's browser build does).
const inlineDataFiles = {
  name: "inline-data-files",
  setup(b) {
    b.onLoad({ filter: /node_modules[\/\\]@foliojs-fork[\/\\].*\.js$/ }, (args) => {
      const dir = dirname(args.path);
      const contents = readFileSync(args.path, "utf8").replace(
        /(?:require\(['"]fs['"]\)|_?fs(?:\.default)?)\.readFileSync\(\s*(?:__dirname\s*\+\s*['"]([^'"]+)['"]|`\$\{__dirname\}([^`$]+)`)\s*(?:,\s*['"](utf8|base64)['"])?\)/g,
        (_m, rel, relTpl, enc) => {
          const buf = readFileSync(join(dir, rel ?? relTpl));
          return enc ? JSON.stringify(buf.toString(enc)) : `Buffer.from(${JSON.stringify(buf.toString("base64"))}, "base64")`;
        },
      );
      return { contents, loader: "js" };
    });
  },
};

rmSync(OUT, { recursive: true, force: true });
mkdirSync(join(OUT, ".claude-plugin"), { recursive: true });

// Version and changelog, for both bundles.
const define = {
  "process.env.ADMIN_ASSISTANT_VERSION": JSON.stringify(VERSION),
  "process.env.ADMIN_ASSISTANT_CHANGELOG": JSON.stringify(CHANGELOG),
};

await build({
  entryPoints: ["tools/server/src/index.ts"],
  bundle: true,
  platform: "node",
  target: "node22",
  format: "esm",
  outfile: join(OUT, "server", "index.mjs"),
  banner: { js: "import{createRequire as __cr}from'module';const require=__cr(import.meta.url);" },
  logLevel: "warning",
  plugins: [inlineDataFiles],
  define,
});

// Every data file must have been inlined; a leftover read would crash the server.
const bundled = readFileSync(join(OUT, "server", "index.mjs"), "utf8");
if (/readFileSync\(\s*(__dirname|`\$\{__dirname)/.test(bundled)) throw new Error("Bundle still reads files next to its code (__dirname); extend inlineDataFiles.");

cpSync(".claude/skills", join(OUT, "skills"), { recursive: true });
cpSync(".claude/agents", join(OUT, "agents"), { recursive: true });
cpSync(".claude/hooks", join(OUT, "hooks"), { recursive: true });
cpSync("tools/plugin-files", OUT, { recursive: true });
// The update notice shares its code with the server, but runs after every one of our
// tools: a small file of its own starts much faster than the whole server.
await build({
  entryPoints: ["tools/server/src/update-notice-hook.ts"],
  bundle: true,
  platform: "node",
  target: "node22",
  format: "esm",
  outfile: join(OUT, "hooks", "update-notice.mjs"),
  logLevel: "warning",
  define,
});
cpSync("CHANGELOG.md", join(OUT, "CHANGELOG.md"));

// Workers: drop the `tools:` allowlist. A plugin's tool names differ by client
// (mcp__plugin_scaryletters_scaryletters__x in Claude Code, with an extra
// prefix in Cowork), and a list that matches nothing stops the worker from
// starting. The allowed tools become an instruction instead.
for (const f of readdirSync(join(OUT, "agents"))) {
  const p = join(OUT, "agents", f);
  const text = readFileSync(p, "utf8");
  const m = text.match(/^tools:\s*(.+)\n/m);
  if (!m) continue;
  const names = m[1].split(",").map((t) => t.trim().replace(/^mcp__scaryletters__/, ""));
  const rule =
    `\nUse only these scaryletters tools: ${names.map((n) => "`" + n + "`").join(", ")}. ` +
    "Don't use any other tool, and never other mail or Drive connectors.\n";
  writeFileSync(p, text.replace(m[0], "").replace(/^(---\n[\s\S]*?\n---\n)/, `$1${rule}`));
}
chmodSync(join(OUT, "server", "start.sh"), 0o755);

writeFileSync(
  join(OUT, ".claude-plugin", "plugin.json"),
  JSON.stringify(
    {
      name: "scaryletters",
      displayName: "ScaryLetters",
      version: VERSION,
      description: "Personal admin assistant: mail, scans, filing, notes, signing and letters. Every outbound action asks first.",
      author: { name: "ScaryLetters contributors" },
      license: "MIT",
    },
    null,
    2,
  ) + "\n",
);

console.log(`Plugin ${VERSION} built in ${OUT}/.`);

// Changed plugin, same version as the last commit: users wouldn't get it.
try {
  const committed = JSON.parse(execFileSync("git", ["show", `HEAD:${OUT}/.claude-plugin/plugin.json`], { encoding: "utf8" })).version;
  const changed = execFileSync("git", ["status", "--porcelain", "--", OUT], { encoding: "utf8" }).trim() !== "";
  if (changed && committed === VERSION) {
    console.warn(`\nWarning: plugin/ changed but the version is still ${VERSION}. Bump "version" in package.json and build again, or users won't be offered the update.`);
  }
} catch {
  // Not a git checkout, or no committed plugin yet.
}
