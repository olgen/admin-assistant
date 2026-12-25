#!/usr/bin/env node
// Make the pictures and the film of the website from the demo folder (site/demo) and
// the assistant's own code. Run on a Mac with Google Chrome and ffmpeg:
//
//   npm run site:media                all of it
//   npm run site:media -- letters     only some: pile, code, letters, graph, film, cards, gift
//   npm run site:media -- song FILE   the song of the game, from a Suno export
//
// The results are committed (site/assets/media), so building the site needs none of this.

import QRCode from "qrcode";
import { chromium } from "playwright-core";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { build as buildGraph } from "../tools/graph/build.ts";
import { serve } from "../tools/graph/server.ts";
import { parseLetter, renderLetter } from "../tools/server/src/letters.ts";
import { epcPayload } from "../tools/server/src/payments.ts";
import { signPdf } from "../tools/server/src/signing.ts";
import { letters, payment, reply } from "./demo/letters.mjs";
import { gift } from "./src/drawings.mjs";
import { PILE_CSS, pileHtml } from "./src/envelopes.mjs";
import { cardHtml, filmHtml } from "./src/film.mjs";
import { LETTER_CSS, letterHtml } from "./src/letter.mjs";

const SITE = import.meta.dirname;
const DEMO = join(SITE, "demo/Admin Assistant");
const MEDIA = join(SITE, "assets/media");
const FPS = 30;
const wanted = process.argv.slice(2);
const doing = (name) => !wanted.length || wanted.includes(name);

mkdirSync(MEDIA, { recursive: true });
const work = mkdtempSync(join(tmpdir(), "scaryletters-site-"));
const browser = await chromium.launch({ channel: "chrome" });

/** Re-encode a PNG as WebP with Chrome, so no other image tool is needed. */
async function webp(png, file, quality = 0.86, width = 0) {
  const page = await browser.newPage();
  const data = await page.evaluate(async ([src, q, w]) => {
    const img = new Image();
    img.src = src;
    await img.decode();
    const c = document.createElement("canvas");
    c.width = w || img.width;
    c.height = Math.round((c.width / img.width) * img.height);
    const ctx = c.getContext("2d");
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL("image/webp", q);
  }, [`data:image/png;base64,${png.toString("base64")}`, quality, width]);
  await page.close();
  writeFileSync(join(MEDIA, file), Buffer.from(data.split(",")[1], "base64"));
  console.log("  " + file);
}

/** The first page of a PDF, drawn sharply by macOS Quick Look. */
function pdfPng(file, height) {
  execFileSync("/usr/bin/qlmanage", ["-t", "-s", String(height), "-o", work, file], { stdio: "ignore" });
  return readFileSync(join(work, `${basename(file)}.png`));
}

async function makePile() {
  console.log("Pile");
  const page = await browser.newPage({ viewport: { width: 1520, height: 1200 }, deviceScaleFactor: 1.1 });
  await page.setContent(`<style>body{margin:70px 60px}${PILE_CSS}</style>${pileHtml()}`);
  await webp(await page.screenshot({ omitBackground: true }), "pile.webp", 0.88);
  await page.close();
}

async function makeCode() {
  console.log("Payment code"); // the same GiroCode the assistant would make
  const svg = await QRCode.toString(epcPayload(payment).payload, { errorCorrectionLevel: "M", margin: 4, type: "svg" });
  writeFileSync(join(MEDIA, "girocode.svg"), svg);
}

async function makeLetters() {
  console.log("Letters");
  const page = await browser.newPage({ viewport: { width: 794, height: 1123 }, deviceScaleFactor: 1.25 });
  for (const l of letters) {
    for (const marked of [false, true]) {
      await page.setContent(`<style>body{margin:0}${LETTER_CSS}</style>${letterHtml(l, { marked })}`);
      await webp(await page.screenshot(), `${l.id}${marked ? "-marked" : ""}.webp`);
    }
  }

  // Anna's signature, then her reply through the assistant's real letter and signing code.
  await page.setViewportSize({ width: 560, height: 190 });
  await page.setContent(`<body style="margin:0"><svg width="560" height="190" fill="none" stroke="#1c3f94" stroke-width="4" stroke-linecap="round">
    <text x="26" y="128" transform="rotate(-4 26 128)" font-family="Savoye LET" font-size="150" fill="#1c3f94" stroke="none">Anna Muster</text>
    <path d="M70 158C190 138 350 136 508 118"/></svg>`);
  const signature = join(work, "signature.png");
  writeFileSync(signature, await page.screenshot({ omitBackground: true }));
  await page.close();

  const source = join(DEMO, reply.source);
  const out = join(work, "reply.pdf");
  const r = await renderLetter(parseLetter(readFileSync(source, "utf8")), dirname(source), 560 / 190);
  writeFileSync(out, r.pdf);
  const { outputPath } = await signPdf(signature, { inputPath: out, ...r.signature });
  await webp(pdfPng(out, 1404), `${reply.id}.webp`);
  await webp(pdfPng(outputPath, 1404), `${reply.id}-signed.webp`);
}

async function makeGraph() {
  console.log("Graph");
  const root = join(work, "Admin Assistant");
  cpSync(DEMO, root, { recursive: true });
  for (const l of letters) {
    mkdirSync(dirname(join(root, l.path)), { recursive: true });
    writeFileSync(join(root, l.path), "sample");
  }
  const opts = { root, db: join(work, "graph.db"), ledger: [] };
  buildGraph(opts);
  const { server, url } = await serve(opts, { port: 0, demo: true });
  for (const scheme of ["light", "dark"]) {
    const page = await browser.newPage({ viewport: { width: 1360, height: 820 }, deviceScaleFactor: 1.4, colorScheme: scheme });
    await page.goto(url);
    await page.waitForTimeout(3500); // the layout settles
    // Show the landlord that the flat and the office have in common.
    await page.fill("#find", "Beispiel Wohnen");
    await page.waitForTimeout(600);
    await page.press("#find", "Enter");
    await page.waitForTimeout(400);
    await page.fill("#find", "");
    await page.getByRole("button", { name: "2 steps" }).click();
    await page.evaluate(() => document.activeElement.blur());
    await page.mouse.move(700, 800);
    await page.waitForTimeout(3500);
    await webp(await page.screenshot(), `graph-${scheme}.webp`);
    await page.close();
  }
  server.close();
}

const pageFile = (name, html) => {
  // Next to assets/, so that fonts and pictures load by relative path.
  const file = join(SITE, `.${name}.tmp.html`);
  writeFileSync(file, html);
  return { url: pathToFileURL(file).href, done: () => rmSync(file, { force: true }) };
};

async function makeFilm(theme) {
  console.log(`Film, ${theme}`);
  const { url, done } = pageFile(`film-${theme}`, filmHtml(theme));
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1.5 });
  page.on("pageerror", (e) => { throw e; });
  await page.goto(url);
  await page.evaluate(() => document.fonts.ready);
  const seconds = await page.evaluate(() => window.DURATION);
  const file = join(MEDIA, `film-${theme}.mp4`);
  const ff = spawn("ffmpeg", ["-y", "-loglevel", "error", "-f", "image2pipe", "-framerate", String(FPS), "-c:v", "mjpeg", "-i", "-",
    "-vf", "scale=out_color_matrix=bt709:out_range=tv,format=yuv420p", "-c:v", "libx264", "-preset", "slow", "-tune", "animation", "-crf", "25",
    "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-movflags", "+faststart", file], { stdio: ["pipe", "inherit", "inherit"] });
  for (let i = 0; i < seconds * FPS; i++) {
    await page.evaluate((t) => window.seek(t), i / FPS);
    const frame = await page.screenshot({ type: "jpeg", quality: 95 });
    if (!ff.stdin.write(frame)) await once(ff.stdin, "drain");
  }
  ff.stdin.end();
  const [code] = await once(ff, "close");
  if (code) throw new Error(`ffmpeg stopped with code ${code}`);
  const poster = await page.evaluate(() => window.POSTER);
  await page.evaluate((t) => window.seek(t), poster);
  await webp(await page.screenshot(), `film-${theme}.webp`);
  await page.close();
  done();
  console.log("  " + basename(file));
}

async function makeCards() {
  console.log("Cards"); // link preview, and the picture in the README
  // The logo as a picture, on the site's paper color: phone home screens, Google's sign-in page.
  const icon = pageFile("logo", '<body style="margin:0;background:#faf9f5"><img src="assets/logo.svg" style="display:block;width:432px;margin:40px">');
  const square = await browser.newPage({ viewport: { width: 512, height: 512 } });
  await square.goto(icon.url);
  await square.screenshot({ path: join(MEDIA, "logo.png") });
  await square.close();
  icon.done();
  for (const theme of ["light", "dark"]) {
    const { url, done } = pageFile(`card-${theme}`, cardHtml(theme));
    const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
    await page.goto(url);
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: join(MEDIA, `card-${theme}.png`) });
    await page.close();
    done();
  }
}

/** What people see when someone sends them the link: the present from the page (gift.js), still wrapped. */
async function makeGift() {
  console.log("Gift");
  const css = ["tokens.css", "style.css"].map((f) => readFileSync(join(SITE, "src", f), "utf8")).join("\n");
  const { url, done } = pageFile("gift", `<!doctype html><html lang="en" data-theme="dark"><meta charset="utf-8"><style>${css}
.gift .floor { background-position: 60px 0, 0 -120px; } .gift .floor::after { background: radial-gradient(circle at 50% 48%, transparent 30%, #1b120ce0 92%); }
.gift .box { --cy: 40%; --band: 62px; width: 640px; height: 452px; margin-left: -320px; top: 89px; rotate: -3deg; } .bow { width: 372px; }
.tag { left: 71%; top: 268px; width: max-content; padding: 42px 38px 26px; transform: rotate(5deg); } .tag h2 { font-size: 46px; } .tag :not(h2) { display: none !important; }
.twig { width: 390px; }</style><body>${gift()}<script>document.querySelector("#gift").show(); document.querySelector("#gift-title").textContent = "Just for you!";</script></body></html>`);
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
  await page.goto(url);
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: join(MEDIA, "gift.jpg"), type: "jpeg", quality: 88 }); // WhatsApp skips pictures that are too heavy
  await page.close();
  done();
}

try {
  if (doing("pile")) await makePile();
  if (doing("code")) await makeCode();
  if (doing("letters")) await makeLetters();
  if (doing("graph")) await makeGraph();
  if (doing("film")) await Promise.all(["light", "dark"].map(makeFilm)); // side by side: half the time
  if (doing("cards")) await makeCards();
  if (doing("gift")) await makeGift();

  // ---- The song of the game: npm run site:media -- song "Choo-choo mail.m4a" ----
  // Suno's M4A export carries the lyrics with the time of every line. `start` is where a round begins: the first chorus.
  const songFile = wanted[wanted.indexOf("song") + 1];
  if (wanted.includes("song")) {
    if (!songFile) throw new Error("Which file? npm run site:media -- song <the M4A from Suno>");
    const run = (cmd, args) => execFileSync(cmd, args, { encoding: "utf8" });
    run("ffmpeg", ["-y", "-loglevel", "error", "-i", songFile, "-map", "0:a:0", "-map_metadata", "-1", "-ar", "44100", "-b:a", "112k", join(MEDIA, "song.mp3")]);
    const length = Number(run("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", join(MEDIA, "song.mp3")]));
    const sec = (t) => { const [h, m, s] = t.replace(",", ".").split(":").map(Number); return Number((h * 3600 + m * 60 + s).toFixed(2)); };
    const lines = run("ffmpeg", ["-loglevel", "error", "-i", songFile, "-map", "0:s:0", "-f", "srt", "-"]).trim().split(/\n\s*\n/)
      .map((c) => { const [, time, ...text] = c.split("\n"), [t, end] = time.split(" --> ").map(sec); return { t, end, text: text.join(" ").trim() }; });
    const chorus = lines.find((l) => l.text === "[Chorus]");
    writeFileSync(join(MEDIA, "song.json"), JSON.stringify({ length, start: chorus ? Number((chorus.t - 0.53).toFixed(2)) : 0, lines: lines.filter((l) => !/^\[.*\]$/.test(l.text)) }));
    console.log("  song.mp3, song.json");
  }
} finally {
  await browser.close();
  rmSync(work, { recursive: true, force: true });
}
