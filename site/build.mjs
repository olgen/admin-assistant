#!/usr/bin/env node
// Build the website into build/site. Needs only Node: no packages, no browser.
//
//   npm run site             build once
//   npm run site -- --serve  build, serve on http://localhost:4750 and rebuild on every change
//
// The version and "what's new" come from package.json and CHANGELOG.md, the folder and
// its notes from site/demo. Pictures and film are made by site/media.mjs and committed.

import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, watch, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { basename, extname, join, normalize, posix } from "node:path";
import { pathToFileURL } from "node:url";

const SITE = import.meta.dirname;
const ROOT = join(SITE, "..");
const OUT = join(ROOT, "build/site");
const read = (...p) => readFileSync(join(...p), "utf8");
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// ---- A small Markdown renderer: what notes and changelog use, nothing more ----

function inline(s, link = (href) => esc(href)) {
  return esc(s)
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*(.+?)\*\*/g, "<b>$1</b>")
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, text, href) => link(href, text));
}

function markdown(src, link) {
  return src.trim().split(/\n\s*\n/).map((b) => {
    const lines = b.split("\n");
    const h = /^(#{1,4}) (.*)/.exec(lines[0]);
    // Headings start at h4: they sit inside a section of the page.
    if (h) return `<h${Math.min(6, h[1].length + 3)}>${inline(h[2], link)}</h${Math.min(6, h[1].length + 3)}>` + (lines.length > 1 ? markdown(lines.slice(1).join("\n"), link) : "");
    if (lines.every((l) => l.startsWith("- "))) return `<ul>${lines.map((l) => `<li>${inline(l.slice(2), link)}</li>`).join("")}</ul>`;
    if (lines[0].startsWith("|")) {
      const cells = (l) => l.split("|").slice(1, -1).map((c) => inline(c.trim(), link));
      return `<table><tr>${cells(lines[0]).map((c) => `<th>${c}</th>`).join("")}</tr>${lines.slice(2).map((l) => `<tr>${cells(l).map((c) => `<td>${c}</td>`).join("")}</tr>`).join("")}</table>`;
    }
    return `<p>${lines.map((l) => inline(l, link)).join("<br>")}</p>`;
  }).join("\n");
}

// ---- The demo folder ----

function demoFiles(letters, reply) {
  const base = join(SITE, "demo/Admin Assistant");
  const files = new Map(); // path → html of the reading pane
  const picture = (id, alt) => `<img src="assets/media/${id}.webp" width="992" height="1404" alt="${esc(alt)}" loading="lazy">`;
  const notes = readdirSync(base, { recursive: true }).map((p) => p.replaceAll("\\", "/")).filter((p) => p.endsWith(".md"));
  const pdfs = letters.map((l) => [l.path, picture(l.id, `Letter from ${l.brand.name}: ${l.subject}`)]);
  const stem = reply.source.slice(0, -3);
  pdfs.push([`${stem}.pdf`, picture(reply.id, "The objection, rendered as a letter")], [`${stem}-signed.pdf`, picture(`${reply.id}-signed`, "The objection with Anna's signature")]);
  const all = new Set([...notes, ...pdfs.map(([p]) => p)]);
  for (const p of notes) {
    const m = /^(?:---\n([\s\S]*?)\n---\n)?([\s\S]*)$/.exec(read(base, p));
    const link = (href, text) => {
      const target = decodeURIComponent(href.startsWith("/") ? href.slice(1) : href.startsWith("Entities/") ? href : posix.join(posix.dirname(p), href));
      if (!all.has(target)) throw new Error(`${p}: link to ${target}, which is not in the demo folder`);
      return `<button type="button" class="link" data-open="${esc(target)}">${text}</button>`;
    };
    files.set(p, (m[1] ? `<pre class="fields">${m[1].split("\n").map((l) => esc(l).replace(/^(\s*-?\s*\{?)?([\w-]+)(:)/, "$1<b>$2</b>$3")).join("\n")}</pre>` : "") + markdown(m[2], link));
  }
  for (const [p, html] of pdfs) files.set(p, html);
  return files;
}

/** The folders of the demo as a tree: person or company, topics, files. */
function folderTree(files, icon) {
  const tree = {};
  for (const p of files.keys()) {
    const m = /^Entities\/([^/]+)\/(?:Matters\/)?(.+\/.+)$/.exec(p);
    if (m) [m[1], ...m[2].split("/")].reduce((at, part, i, all) => (at[part] ??= i === all.length - 1 ? null : {}), tree);
  }
  const count = (x) => Object.values(x).reduce((n, y) => n + (y ? count(y) : 1), 0);
  const OPEN = ["Anna Muster", "Kasse Nord", "Muster Ventures", "Expenses"];
  const draw = (node) => `<ul>${Object.entries(node).sort(([a, x], [b, y]) => !x - !y || a.localeCompare(b, "de")).map(([name, x]) => x
    ? `<li><details${OPEN.includes(name) ? " open" : ""}><summary>${icon("folder")}<b>${esc(name)}</b><span>${count(x)} ${count(x) === 1 ? "file" : "files"}</span></summary>${draw(x)}</details></li>`
    : `<li class="leaf">${icon(extname(name).slice(1))}<span>${esc(name)}</span></li>`).join("")}</ul>`;
  return draw(tree);
}

function folder(files, open, icon) {
  const tree = {};
  for (const p of files.keys()) p.split("/").reduce((at, part, i, all) => (at[part] ??= i === all.length - 1 ? p : {}), tree);
  const draw = (node) => `<ul>${Object.entries(node)
    .sort(([a, x], [b, y]) => (typeof x === "string") - (typeof y === "string") || a.localeCompare(b, "de"))
    .map(([name, x]) => typeof x === "string"
      ? `<li><button type="button" data-open="${esc(x)}"${x === open ? ' aria-current="true"' : ""}>${icon(extname(name).slice(1))}<span>${esc(name)}</span></button></li>`
      : `<li><details${["Entities", "Anna Muster", "Matters", "Kasse Nord", "Stadtstrom"].includes(name) ? " open" : ""}><summary>${icon("folder")}<span>${esc(name)}</span></summary>${draw(x)}</details></li>`)
    .join("")}</ul>`;
  return {
    tree: draw(tree),
    pane: files.get(open),
    templates: [...files].map(([p, html]) => `<template data-file="${esc(p)}">${html}</template>`).join("\n"),
  };
}

// ---- The red pill: the real thing, from the source ----

function noteSource(path) {
  const [, head, body] = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(read(SITE, "demo/Admin Assistant", path));
  const yaml = esc(head).replace(/^(\s*-?\s*\{?)?([\w-]+)(:)/gm, "$1<b>$2</b>$3");
  return `<pre class="fields">---\n${yaml}\n---\n${esc(body.trim()).replace(/^(#+ .*)$/gm, "<strong>$1</strong>")}</pre>`;
}

function schema() {
  const graph = read(ROOT, "tools/graph/build.ts"), text = read(ROOT, "tools/server/src/text-store.ts");
  const show = [[graph, "table nodes"], [graph, "table edges"], [graph, "table matters"], [graph, "table bills"], [graph, "view open_bills"], [text, "table if not exists texts"], [text, "virtual table if not exists text_search"]];
  const sql = show.map(([src, what]) => {
    const found = new RegExp(`^create ${what}\\b[\\s\\S]*?;`, "m").exec(src.replace(/ *-- .*$/gm, ""))?.[0];
    if (!found) throw new Error(`The source has no "create ${what}" any more. Change schema() in site/build.mjs.`);
    if (what.includes("view")) return found;
    // One column per line; commas inside brackets stay.
    const open = found.indexOf("("), inner = found.slice(open + 1, found.lastIndexOf(")"));
    const parts = []; let depth = 0, part = "";
    for (const c of inner.replace(/\s+/g, " ")) { depth += (c === "(") - (c === ")"); if (c === "," && !depth) { parts.push(part.trim()); part = ""; } else part += c; }
    return `${found.slice(0, open).trim()} (\n${[...parts, part.trim()].map((p) => `  ${p}`).join(",\n")}\n);`;
  }).join("\n\n");
  return `<pre class="fields">${esc(sql).replace(/\b(create|virtual|table|view|if not exists|using|primary key|not null|references|unique|default|as|select|from|left join|on|where|in|order by|is null)\b/g, "<b>$1</b>")}</pre>`;
}

// ---- Changelog ----

function news(count = 3) {
  return read(ROOT, "CHANGELOG.md").split(/^## /m).slice(1)
    .map((s) => ({ head: /^(\S+) \((.+?)\)/.exec(s), items: [...s.matchAll(/^- (.+)$/gm)].map((m) => m[1]) }))
    // Small fixes stay in the changelog; the page shows versions with something new.
    .filter((v) => v.head && v.items.some((i) => i.startsWith("New: ")))
    .slice(0, count)
    .map(({ head, items }) => {
      const first = items.filter((i) => i.startsWith("New: ")).slice(0, 2).map((i) => i.slice(5).split(/(?<=[a-z)”"][.?]) (?=[A-Z])/)[0]);
      return `<li><p class="version">${head[1]} <time>${head[2]}</time></p><div>${first.map((t) => `<p>${inline(t[0].toUpperCase() + t.slice(1))}</p>`).join("")}</div></li>`;
    }).join("\n");
}

// ---- Build ----

export async function build() {
  const fresh = (f) => import(`${pathToFileURL(join(SITE, f)).href}?${statSync(join(SITE, f)).mtimeMs}`);
  const { letters, payment, reply } = await fresh("demo/letters.mjs");
  const { icon } = await fresh("src/film.mjs");
  const { NAME, REPO, SITE_URL, CONTACT_EMAIL, XMAS } = await fresh("config.mjs");
  const { elves, tree: tannenbaum, poster } = await fresh("src/drawings.mjs");
  const { cases, period } = await fresh("cases.mjs");
  const start = "Entities/Anna Muster/Matters/Kasse Nord/notes.md";
  const files = demoFiles(letters, reply);
  const { tree, pane, templates } = folder(files, start, icon);
  const values = {
    iban: payment.iban.replace(/(.{4})/g, "$1 ").trim(),
    payee: payment.name,
    amount: payment.amount.toFixed(2),
    reference: payment.reference,
    period,
    xmas: XMAS ? ' class="xmas"' : "",
    bank_first: XMAS ? "Ho-ho-hopefully that’s paid already" : "It checks the bank first",
    show_folder: XMAS ? "A folder structure you’d even show Santa" : "A folder structure you’d even show your mother",
    tannenbaum: XMAS ? `<section class="oh"><div><h2>O&nbsp;Tannenbaum, O&nbsp;Tannenbaum, how official are thy letters</h2><p class="intro">Decorated with unopened post. Under the tree: more post.</p></div>${tannenbaum()}</section>` : "",
    call: `<section class="call">${XMAS ? poster() : '<img src="assets/logo.svg" width="180" height="180" alt="">'}<div><h2>${XMAS ? "Santa wants YOU to deal with your mail" : "Deal with your mail"}</h2><p class="intro">${XMAS ? "Get off the naughty list. " : ""}Deal with your paperwork today!</p><p class="actions"><a class="button" href="#install">Install it</a><a class="button quiet" href="${REPO}">See it on GitHub</a></p></div></section>`,
    elves: elves(),
    note_source: noteSource(start),
    schema: schema(),
    merry: XMAS ? ' Merry&nbsp;Xmas! <span aria-hidden="true">🎄</span>' : "",
    cases: cases.map(([n, what]) => `<li><b>${esc(n)}</b> <span>${esc(what)}</span></li>`).join("\n"),
    version: JSON.parse(read(ROOT, "package.json")).version,
    repo: REPO,
    slug: REPO.replace("https://github.com/", ""),
    url: SITE_URL,
    name: NAME,
    plugin: JSON.parse(read(ROOT, "package.json")).name,
    marketplace: JSON.parse(read(ROOT, ".claude-plugin/marketplace.json")).name,
    contact: CONTACT_EMAIL && `<a href="mailto:${esc(CONTACT_EMAIL)}">Write to us</a>`,
    start,
    // Counted in the source, so the page can't fall behind.
    tools: readdirSync(join(ROOT, "tools/server/src")).reduce((n, f) => n + [...read(ROOT, "tools/server/src", f).matchAll(/\.registerTool\(/g)].length, 0),
    skills: readdirSync(join(ROOT, ".claude/skills")).length,
    tree, pane, templates,
    folders: folderTree(files, icon),
    icon_pdf: icon("pdf"),
    icon_md: icon("md"),
    news: news(),
    renames: letters.map((l, i) => `<li><s>Scan_00${47 - i * 3}.pdf</s><b>${esc(basename(l.path))}</b><span>${esc(l.path.split("/").slice(1, -1).join(" › "))}</span></li>`).join("\n"),
  };
  const fill = (file) => read(SITE, file).replace(/\{\{(\w+)\}\}/g, (_, k) => {
    if (!(k in values)) throw new Error(`${file} asks for {{${k}}}, which the build doesn't know.`);
    return values[k];
  });
  const html = fill("src/index.html");
  for (const [, file] of html.matchAll(/"(assets\/[^"]+)"/g)) if (!existsSync(join(SITE, file))) throw new Error(`Missing ${file}. Run: npm run site:media`);

  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, "index.html"), html);
  writeFileSync(join(OUT, "style.css"), read(SITE, "src/tokens.css") + read(SITE, "src/style.css"));
  cpSync(join(SITE, "src/app.js"), join(OUT, "app.js"));
  cpSync(join(SITE, "assets"), join(OUT, "assets"), { recursive: true });
  // Other versions of the page, each in its own folder: /arcade/, /monster/, /compare/.
  cpSync(join(SITE, "variants"), join(OUT), { recursive: true });
  for (const v of readdirSync(join(SITE, "variants"))) writeFileSync(join(OUT, v, "index.html"), fill(`variants/${v}/index.html`));
}

function serve(port) {
  const TYPES = { ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript", ".svg": "image/svg+xml", ".webp": "image/webp", ".png": "image/png", ".mp4": "video/mp4", ".woff2": "font/woff2" };
  createServer({ maxHeaderSize: 262144 }, (req, res) => {
    const path = normalize(decodeURIComponent(new URL(req.url, "http://localhost").pathname)).replace(/\/$/, "/index.html");
    const file = join(OUT, path);
    if (!file.startsWith(OUT) || !existsSync(file) || !statSync(file).isFile()) return res.writeHead(404).end("Not found");
    const body = readFileSync(file);
    const head = { "content-type": TYPES[extname(file)] ?? "application/octet-stream", "cache-control": "no-store", "accept-ranges": "bytes" };
    const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? ""); // browsers want this for video
    if (!range) return res.writeHead(200, head).end(body);
    const from = Number(range[1]), to = Math.min(Number(range[2] || body.length - 1), body.length - 1);
    res.writeHead(206, { ...head, "content-range": `bytes ${from}-${to}/${body.length}` }).end(body.subarray(from, to + 1));
  }).listen(port, "127.0.0.1", () => console.log(`http://localhost:${port}`));
  let timer;
  const again = () => { clearTimeout(timer); timer = setTimeout(() => build().then(() => console.log("rebuilt"), (e) => console.error(e.message)), 150); };
  for (const p of ["site/config.mjs", "site/cases.mjs", "site/src", "site/variants", "site/demo", "site/assets", "CHANGELOG.md", "package.json"]) watch(join(ROOT, p), { recursive: !/\.\w+$/.test(p) }, again);
}

await build();
console.log("Built build/site");
if (process.argv.includes("--serve")) serve(Number(process.env.PORT) || 4750);
