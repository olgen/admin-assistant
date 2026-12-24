// npm run graph -- <command>   (see README.md)

import { join } from "node:path";
import { tmpdir } from "node:os";
import { build, type BuildOptions } from "./build.ts";
import { writeDemo } from "./demo.ts";
import { liveOptions } from "./live.ts";
import { QUERIES, gaps, related, search, sql, withDb, type Row } from "./queries.ts";
import { linkedPath } from "../server/src/relations.ts";
import { answerRelation, readProposals } from "./relations.ts";
import { serve } from "./server.ts";
import { textSource } from "../server/src/drive.ts";
import { checkIndex } from "../server/src/index-check.ts";
import { liveStore, storeSize, update } from "../server/src/text-store.ts";

const args = process.argv.slice(2);
const flag = (name: string) => {
  const at = args.indexOf(`--${name}`);
  if (at >= 0) args.splice(at, 1);
  return at >= 0;
};
const demo = flag("demo");
const json = flag("json");
const opts = { mentions: flag("mentions"), documents: flag("documents"), throughEntities: flag("through-entities") };
const [command = "help", ...rest] = args;

const options = (): BuildOptions => (demo ? writeDemo(join(tmpdir(), "admin-assistant-graph-demo")) : liveOptions());

function table(rows: Row[]) {
  if (json) return console.log(JSON.stringify(rows, null, 2));
  if (!rows.length) return console.log("Nothing.");
  for (const r of rows) {
    console.log(Object.entries(r).filter(([k, v]) => v !== null && v !== "" && k !== "matter_id").map(([k, v]) => `${k}: ${v}`).join(" | "));
  }
  console.log(`(${rows.length})`);
}

try {
  const o = ["help", "texts", "check"].includes(command) ? undefined : options();
  // Building takes well under a second, so every command works on the current files.
  const built = o && build(o);
  if (command === "build") console.log(`${built!.nodes} nodes, ${built!.edges} edges in ${built!.ms} ms → ${built!.db}`);
  else if (command === "texts") {
    const store = liveStore();
    if (!store) liveOptions(); // throws and says why
    const r = await update(store!, textSource, { limit: Number(rest[0]) || 100, onProgress: (n) => n % 25 === 0 && console.error(`${n} …`) });
    console.log(JSON.stringify({ ...r, storeMB: Math.round(storeSize(store!) / 1e5) / 10 }, null, 2));
  } else if (command === "check") {
    const store = liveStore();
    if (!store) liveOptions(); // throws and says why
    const c = await checkIndex(store!);
    if (json) console.log(JSON.stringify(c, null, 2));
    else {
      console.log(`${c.indexed} of ${c.documents} documents are indexed.`);
      for (const m of c.missing.slice(0, 50)) console.log(`  ${m.state.padEnd(7)} ${m.path}${m.detail ? `: ${m.detail}` : ""}`);
      if (c.missing.length > 50) console.log(`  … and ${c.missing.length - 50} more`);
      if (c.missing.length) console.log("Get what is missing: npm run graph -- texts");
      const other = Object.entries(c.otherKinds).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${n} ${k}`);
      if (other.length) console.log(`Kinds that are only indexed by name: ${other.join(", ")}`);
    }
    if (c.missing.length) process.exitCode = 1;
  } else if (command === "serve") {
    const { url } = await serve(o!, { port: Number(process.env.PORT) || 4747, demo });
    console.log(`Graph: ${url}`);
  } else if (command === "gaps") {
    const g = withDb(o!.db, (db) => gaps(db));
    if (json) console.log(JSON.stringify(g, null, 2));
    else {
      console.log("Documents named in a note:", g.documents["by name"], "| only their folder is named:", g.documents["by folder"], "| nowhere:", g.documents.no);
      console.log("\nFolders with documents no note speaks of:");
      table(g.folders);
      console.log("\nProblems:");
      table(g.problems);
    }
  } else if (command === "related") {
    const depth = /^\d$/.test(rest.at(-1) ?? "") ? Number(rest.pop()) : 2;
    const r = withDb(o!.db, (db) => related(db, rest.join(" "), depth, opts));
    if (json) console.log(JSON.stringify(r, null, 2));
    else {
      console.log(`${r.start.title} (${r.start.type}), up to ${depth} edges:`);
      for (const x of r.related) console.log(`${"  ".repeat(x.depth)}${x.depth}. ${x.from} ${x.via} ${x.title} (${x.type}${x.entity && x.type === "Matter" ? `, ${x.entity}` : ""})${x.status === "proposed" ? " [proposed]" : ""}`);
      console.log(`(${r.related.length})`);
    }
  } else if (command === "search") table(withDb(o!.db, (db) => search(db, rest.join(" "))));
  else if (command === "proposals" || command === "yes" || command === "no") {
    // Numbers are places in the file, so they stay the same while answers come in.
    const all = readProposals(o!.relationsFile).relations;
    const open = new Set(withDb(o!.db, (db) => sql(db, "select ref from edges where origin = 'proposal'").rows).map((r) => r.ref));
    const waiting = all.map((r, i) => ({ n: i + 1, r })).filter(({ r }) => open.has(JSON.stringify([r.in, r.type, r.to])));
    if (command === "proposals") {
      const short = (p: string) => p.replace(/^Entities\//, "").replace(/\/Matters\//, "/").replace(/\/(notes|profile)\.md$/, "").replace(/^Parties\/(.*)\.md$/, "$1");
      table(waiting.map(({ n, r }) => ({ n, in: short(r.in), relation: r.type, to: short(linkedPath(r.to) ?? r.to), until: r.until ?? null, quote: r.quote ?? null })));
    } else {
      const wanted = rest.flatMap((a) => a.split(",")).filter(Boolean).flatMap((a) => {
        const [, from, to] = /^(\d+)(?:-(\d+))?$/.exec(a) ?? [];
        if (!from) throw new Error(`Not a number or range: ${a}`);
        return Array.from({ length: Number(to ?? from) - Number(from) + 1 }, (_, i) => Number(from) + i);
      });
      const hits = waiting.filter((w) => wanted.includes(w.n));
      for (const { r } of hits) answerRelation(o!, r, command === "yes" ? "confirmed" : "rejected");
      const skipped = wanted.filter((n) => !hits.some((h) => h.n === n));
      console.log(`${hits.length} written into the notes${skipped.length ? `; not waiting for an answer: ${skipped.join(", ")}` : ""}. ${waiting.length - hits.length} left.`);
    }
  } else if (command === "sql") table(withDb(o!.db, (db) => sql(db, rest.join(" ")).rows));
  else if (QUERIES[command]) table(withDb(o!.db, (db) => sql(db, QUERIES[command].sql).rows));
  else {
    console.log("npm run graph -- <command> [--demo] [--json]\n");
    console.log("  serve                      open the graph in a browser (this Mac only)");
    console.log("  build                      rebuild the index");
    console.log("  check                      is every document indexed? Lists what is missing (exit code 1)");
    console.log("  texts [n]                  get the text of up to n documents that have none yet (default 100)");
    console.log("  related <name> [depth]     what is connected, up to depth edges (--mentions, --documents, --through-entities)");
    console.log("  proposals                  relations waiting for the user's answer, numbered");
    console.log("  yes|no <numbers>           write the user's answer into the notes, e.g. yes 1-6 8");
    console.log("  search <words>");
    console.log("  gaps                       notes without relations, documents no note speaks of, broken references");
    console.log('  sql "select …"');
    for (const [name, q] of Object.entries(QUERIES)) console.log(`  ${name.padEnd(26)} ${q.about}`);
    if (command !== "help") process.exitCode = 1;
  }
} catch (e) {
  console.error((e as Error).message);
  process.exitCode = 1;
}
