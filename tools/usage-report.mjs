#!/usr/bin/env node
// Token usage of Claude Code sessions, per model, including subagents.
//
// Claude Code stores each session as ~/.claude/projects/<folder>/<id>.jsonl, and
// each subagent's run in <id>/subagents/agent-*.jsonl. Every model reply there
// carries its token counts. This sums them and estimates what the same usage
// would cost at API list prices. On a Claude subscription nothing is billed
// per token: usage counts against the plan's limits instead, and these
// numbers show which parts of a task use the most.
//
// Usage: node tools/usage-report.mjs <session.jsonl> [more.jsonl ...]

import { existsSync, readFileSync, readdirSync } from "node:fs";
import { basename, dirname, join } from "node:path";

// USD per million tokens: input, output. Cache reads cost 10% of input,
// cache writes 125%. Check https://www.anthropic.com/pricing for current prices.
const PRICES = {
  opus: [5, 25],
  sonnet: [3, 15],
  haiku: [1, 5],
};

function family(model) {
  return Object.keys(PRICES).find((k) => model?.includes(k)) ?? "other";
}

function sumFile(path, totals, label) {
  const seen = new Set();
  for (const line of readFileSync(path, "utf8").split("\n")) {
    if (!line.includes('"usage"')) continue;
    let e;
    try {
      e = JSON.parse(line);
    } catch {
      continue;
    }
    const m = e.message;
    if (!m?.usage || !m.model) continue;
    // One reply can be written as several lines (one per content block).
    const key = m.id ?? e.uuid;
    if (seen.has(key)) continue;
    seen.add(key);
    const k = `${label} · ${m.model}`;
    const t = (totals[k] ??= { model: m.model, calls: 0, input: 0, cacheRead: 0, cacheWrite: 0, output: 0 });
    t.calls++;
    t.input += m.usage.input_tokens ?? 0;
    t.cacheRead += m.usage.cache_read_input_tokens ?? 0;
    t.cacheWrite += m.usage.cache_creation_input_tokens ?? 0;
    t.output += m.usage.output_tokens ?? 0;
  }
}

function cost(t) {
  const p = PRICES[family(t.model)];
  if (!p) return null;
  return (t.input * p[0] + t.cacheRead * p[0] * 0.1 + t.cacheWrite * p[0] * 1.25 + t.output * p[1]) / 1e6;
}

const files = process.argv.slice(2);
if (!files.length) {
  console.error("Usage: node tools/usage-report.mjs <session.jsonl> [...]");
  process.exit(1);
}

for (const file of files) {
  const totals = {};
  sumFile(file, totals, "main");
  const subDir = join(dirname(file), basename(file, ".jsonl"), "subagents");
  if (existsSync(subDir)) {
    for (const f of readdirSync(subDir).filter((n) => n.endsWith(".jsonl"))) {
      let type = "subagent";
      const meta = join(subDir, f.replace(".jsonl", ".meta.json"));
      if (existsSync(meta)) {
        try {
          type = JSON.parse(readFileSync(meta, "utf8")).agentType ?? type;
        } catch {}
      }
      sumFile(join(subDir, f), totals, type);
    }
  }
  console.log(`\n${basename(file)}`);
  const k = (n) => (n / 1000).toFixed(1).padStart(8) + "k";
  console.log("part · model".padEnd(48) + "calls".padStart(6) + "input".padStart(10) + "cache rd".padStart(10) + "cache wr".padStart(10) + "output".padStart(10) + "  ~API $");
  let sum = 0;
  for (const [name, t] of Object.entries(totals)) {
    const c = cost(t);
    sum += c ?? 0;
    console.log(name.slice(0, 47).padEnd(48) + String(t.calls).padStart(6) + k(t.input) + k(t.cacheRead) + k(t.cacheWrite) + k(t.output) + "  " + (c == null ? "?" : c.toFixed(2)));
  }
  console.log("total ~API $".padEnd(48) + " ".repeat(46) + "  " + sum.toFixed(2));
}
