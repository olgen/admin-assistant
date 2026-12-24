// The explainer film and the preview card, as pages. The film has no clock of its own:
// window.seek(t) draws the moment t (in seconds), and site/media.mjs photographs every frame.
// To change a scene, edit the texts here and the times in SCENES and in the scene's function.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { letters } from "../demo/letters.mjs";
import { NAME, SITE_URL } from "../config.mjs";
import { PILE_CSS, pileHtml } from "./envelopes.mjs";
import { LETTER_CSS, esc, letterHtml } from "./letter.mjs";

const tokens = readFileSync(join(import.meta.dirname, "tokens.css"), "utf8");
const letter = (id) => letters.find((l) => l.id === id);
const SITE_LABEL = SITE_URL.replace(/^https:\/\/|\/$/g, "");

const NODES = {
  anna: [560, 330, "Anna Muster", "me"], ventures: [905, 255, "Muster Ventures", "me"],
  kasse: [505, 520, "Kasse Nord", "matter"], strom: [650, 560, "Stadtstrom", "matter"], netz: [810, 545, "Netz Musterstadt", "matter"],
  wohnung: [625, 150, "Wohnung", "matter"], buero: [885, 105, "Büro", "matter"], steuer: [1090, 340, "Steuer 2026", "matter"],
  landlord: [755, 85, "Beispiel Wohnen", "party"], tax: [1085, 480, "Zahlenwerk", "party"],
};
const EDGES = [["anna", "ventures"], ["anna", "kasse"], ["anna", "strom"], ["anna", "netz"], ["strom", "netz"], ["anna", "wohnung"], ["ventures", "buero"], ["ventures", "steuer"], ["steuer", "tax"], ["wohnung", "landlord"], ["buero", "landlord"]];

const caption = (title, sub = "") => `<div class="caption"><h2>${title}</h2>${sub && `<p>${sub}</p>`}</div>`;

export function filmHtml(theme) {
  return `<!doctype html><html lang="en" data-theme="${theme}"><meta charset="utf-8"><title>Film</title><style>
${tokens}${LETTER_CSS}${PILE_CSS}
* { box-sizing: border-box; }
body { margin: 0; width: 1280px; height: 720px; overflow: hidden; background: var(--page); color: var(--ink); font: 19px/1.5 var(--sans); }
.scene { position: absolute; inset: 0; }
.caption { position: absolute; left: 80px; top: 190px; width: 390px; }
h2 { margin: 0; font: 480 50px/1.1 var(--serif); letter-spacing: -.02em; text-wrap: balance; }
.caption p { margin: 20px 0 0; font-size: 21px; color: var(--ink2); }
.paper { position: absolute; transform-origin: 0 0; box-shadow: var(--shadow); }
img.paper { width: 794px; }
#s1 h2 { position: absolute; left: 80px; top: 235px; width: 440px; font-size: 68px; } #s1 .pile { position: absolute; left: 500px; top: 72px; transform: scale(.56); transform-origin: 0 0; }
.facts { position: absolute; left: 80px; top: 345px; width: 400px; margin: 0; }
.facts div { border-top: 1px solid var(--line); padding: 11px 0; } .facts dt { font-size: 15px; color: var(--ink2); } .facts dd { margin: 0; font: 520 24px/1.3 var(--serif); }
.window { position: absolute; background: var(--surface); border: 1px solid var(--line); border-radius: 14px; box-shadow: var(--shadow); }
.bar { padding: 15px 20px; border-bottom: 1px solid var(--line); font-size: 16px; color: var(--ink2); } .bar b { color: var(--ink); }
.row { display: flex; gap: 12px; align-items: center; height: 54px; padding: 0 20px; font-size: 18px; white-space: nowrap; }
.row svg, .chip svg { width: 24px; height: 28px; flex: none; }
.chip { position: absolute; display: flex; gap: 12px; align-items: center; height: 54px; padding: 0 20px; border-radius: 10px; font-size: 18px; white-space: nowrap; background: var(--accent); color: var(--on-accent); box-shadow: var(--shadow); }
.chat { left: 540px; top: 95px; width: 660px; height: 530px; padding: 28px 32px; }
.me { margin-left: auto; width: fit-content; background: var(--sunk); border-radius: 14px; padding: 10px 18px; min-height: 48px; }
.brief { margin: 18px 0; } .brief h3 { margin: 14px 0 3px; font: 600 18px/1.4 var(--sans); } .brief p { margin: 0; font: 400 19px/1.45 var(--serif); }
.ask { width: 400px; padding: 22px 24px; left: 80px; top: 420px; } .ask b { font: 520 23px/1.3 var(--serif); } .ask p { margin: 5px 0 16px; font-size: 17px; color: var(--ink2); }
.ask span { display: inline-block; padding: 8px 22px; border-radius: 9px; border: 1px solid var(--line); margin-right: 10px; font-weight: 550; } .ask .yes { background: var(--button); border-color: var(--button); color: var(--on-accent); }
#cursor { position: absolute; width: 30px; }
#envelope { position: absolute; width: 520px; height: 262px; background: #e9e4d6; border-radius: 5px; box-shadow: var(--shadow); color: #23211d; }
#envelope div { position: absolute; left: 42px; bottom: 44px; width: 220px; height: 98px; padding: 15px 18px; border-radius: 7px; background: #fffefb; font: 16px/1.4 "Helvetica Neue", Arial, sans-serif; box-shadow: inset 0 0 0 1px #cfc8b5; }
#envelope svg { position: absolute; right: 26px; top: 24px; width: 62px; }
#s6 svg { position: absolute; inset: 0; } #s6 text { font: 500 16px var(--sans); fill: var(--ink); text-anchor: middle; } #s6 line { stroke: var(--line); stroke-width: 2.5; }
#s6 .hot { stroke: var(--accent); stroke-width: 5; }
#s7 .code { position: absolute; left: 80px; top: 385px; width: 210px; border-radius: 10px; box-shadow: var(--shadow); }
.uses { position: absolute; left: 560px; top: 118px; width: 640px; margin: 0; } .uses div { padding: 19px 0 21px; border-top: 1px solid var(--line); } .uses dt { font: 520 29px/1.25 var(--serif); } .uses dd { margin: 5px 0 0; font-size: 19px; color: var(--ink2); }
#s8 { display: grid; place-content: center; text-align: center; } #s8 img { width: 170px; margin: 0 auto 18px; } #s8 h2 { font-size: 84px; } #s8 p { margin: 22px 0 0; font-size: 25px; color: var(--ink2); } #s8 .url { color: var(--accent-ink); font-weight: 550; }
#note { position: absolute; left: 80px; bottom: 34px; font-size: 14px; color: var(--ink2); }
</style>
<div class="scene" id="s1"><h2>The pile grows. And now a yellow one.</h2>
  ${pileHtml()}</div>
<div class="scene" id="s2">${caption(`Let ${NAME} handle it.`)}
  <dl class="facts"><div><dt>From</dt><dd>Kasse Nord, health insurance</dd></div><div><dt>New contribution</dt><dd>484.80 EUR a month</dd></div><div><dt>Object by</dt><dd>12 February</dd></div></dl>
  <div class="paper big">${letterHtml(letter("kasse-nord"))}</div></div>
<div class="scene" id="s3">${caption("It files the scan where it belongs.", "In your own Google Drive, under a name you can find again.")}
  <div class="window" style="left:540px;top:200px;width:670px;height:285px"><div class="bar">Anna Muster › Matters › <b>Kasse Nord</b></div>
    <div class="row slot"></div><div class="row">${icon("folder")}Letters</div><div class="row">${icon("md")}log.md</div><div class="row">${icon("md")}notes.md</div></div>
  <div class="chip">${icon("pdf")}<span></span></div></div>
<div class="scene" id="s4">${caption("Ask what’s open.", "One short answer. Decisions are numbered, so you can reply in one line.")}
  <div class="window chat"><div class="me q"></div><div class="brief">
    <div><h3>To pay (84.20 EUR)</h3><p>Stadtstrom, by Wed 20 Jan. Shall I prepare the payment code?</p></div>
    <div><h3>Your decisions</h3><p>1. Kasse Nord uses your 2024 income. Shall I write an objection? The deadline is 12 February. I’d say yes.</p><p>2. Extend the office lease by a year?</p></div>
    <div><h3>Waiting on others</h3><p>Netz Musterstadt. I’ll follow up on 1 February.</p></div></div><div class="me a"></div></div></div>
<div class="scene" id="s5">${caption("It writes the reply. You say yes.", "Signing and posting each wait for your OK.")}
  <img class="paper plain" src="assets/media/widerspruch.webp"><img class="paper signed" src="assets/media/widerspruch-signed.webp">
  <div id="envelope"><div>Kasse Nord<br>Postfach 10 00 00<br>12340 Musterstadt</div><svg viewBox="0 0 62 74" fill="none" stroke="#a34a2b" stroke-width="2.5"><rect x="2" y="2" width="58" height="70" stroke-dasharray="4 4"/><circle cx="31" cy="37" r="17"/></svg></div>
  <div class="window ask one"><b>Sign this letter?</b><p>Widerspruch, page 1, above your name</p><span class="yes">Allow</span><span>Deny</span></div>
  <div class="window ask two"><b>Post this letter?</b><p>To Kasse Nord, 12340 Musterstadt</p><span class="yes">Allow</span><span>Deny</span></div>
  <svg id="cursor" viewBox="0 0 24 32"><path d="M2 1v24l6-5 4 10 5-2-4-10h8z" fill="#1f1e1d" stroke="#fff" stroke-width="2"/></svg></div>
<div class="scene" id="s6">${caption("It remembers how things hang together.", "The flat and the office? Same landlord.")}
  <svg viewBox="0 0 1280 720">${EDGES.map(([a, b]) => `<line data-a="${a}" data-b="${b}" class="${b === "landlord" ? "hotline" : ""}"/>`).join("")}
  ${Object.entries(NODES).map(([id, [, , name, kind]]) => `<g data-id="${id}"><circle r="${{ me: 30, matter: 16, party: 18 }[kind]}" fill="var(${{ me: "--ink", matter: "--accent", party: "--ok" }[kind]})"/><text y="${id === "landlord" ? -30 : { me: 54, matter: 40, party: 43 }[kind]}">${name}</text></g>`).join("")}</svg></div>
<div class="scene" id="s7">${caption("Not just letters.", "Any paperwork, in your own words.")}
  <img class="code" src="assets/media/girocode.svg">
  <dl class="uses"><div><dt>“Pay the electricity bill.”</dt><dd>You scan a code with your banking app.</dd></div><div><dt>“Register me with ELSTER.”</dt><dd>It prepares the form, you press send.</dd></div><div><dt>“Find me a dermatologist.”</dt><dd>It searches Doctolib and books after your OK.</dd></div><div><dt>“Send it as a real letter.”</dt><dd>Printed and posted. No stamp needed.</dd></div></dl></div>
<div class="scene" id="s8"><img src="assets/logo.svg"><h2>${NAME}</h2><p>Analyze. Organize. Deal with it.</p><p>Free and open source, for Claude Code on the Mac.</p><p class="url">${SITE_LABEL}</p></div>
<div id="note">All names, letters and amounts are invented.</div>
<script>
const NODES = ${JSON.stringify(NODES)};
const SCENES = { s1: [0, 5], s2: [5, 14.5], s3: [14.5, 22], s4: [22, 34], s5: [34, 46], s6: [46, 54], s7: [54, 61], s8: [61, 66] };
window.DURATION = 66; window.POSTER = 12.5;
const $ = (s) => document.querySelector(s), $$ = (s) => [...document.querySelectorAll(s)];
const ramp = (t, a, b) => { const x = Math.min(1, Math.max(0, (t - a) / (b - a))); return 1 - (1 - x) ** 3; };
const smooth = (t, a, b) => { const x = Math.min(1, Math.max(0, (t - a) / (b - a))); return x * x * (3 - 2 * x); };
const mix = (a, b, p) => a + (b - a) * p;
const put = (el, x, y, s = 1, r = 0, o = 1) => { el.style.transform = \`translate(\${x}px,\${y}px) rotate(\${r}deg) scale(\${s})\`; el.style.opacity = o; };
const rise = (el, t, at, d = 0.6) => { const p = ramp(t, at, at + d); el.style.opacity = p; el.style.transform = \`translateY(\${(1 - p) * 18}px)\`; };
const type = (el, text, t, at, speed = 16) => { const n = Math.max(0, Math.floor((t - at) * speed)); el.textContent = text.slice(0, n); el.style.opacity = t >= at - 0.2 ? 1 : 0; };

const draw = {
  s1(t) {
    // The envelopes drop one by one; the yellow one takes its time.
    $$("#s1 .env").forEach((e, i, all) => { const at = i === all.length - 1 ? 2.9 : 0.1 + i * 0.32, p = ramp(t, at, at + 0.7); e.style.translate = \`0 \${mix(-1500, 0, p)}px\`; });
  },
  s2(t) {
    // The letter comes up, then the page moves down with the reading.
    const p = ramp(t, 0, 1), down = smooth(t, 4.2, 5.8);
    put($(".big"), 560, mix(760, 40, p) - down * 290, 0.84, mix(3, 0, p));
    const at = [1.8, 3, 3.3, 6, 6.6];
    $$("#s2 mark").forEach((m, i) => m.style.setProperty("--sweep", ramp(t, at[i], at[i] + 0.8) * 100 + "%"));
    [1.4, 3.6, 6.8].forEach((a, i) => rise($$(".facts div")[i], t, a));
  },
  s3(t) {
    const go = smooth(t, 3.4, 4.4), chip = $(".chip");
    const from = "Scan_0047.pdf", to = "2027-01-12 Kasse Nord Beitragsbescheid.pdf";
    const del = Math.floor(Math.max(0, t - 1.3) * 26), add = Math.floor(Math.max(0, t - 1.9) * 34);
    chip.lastElementChild.textContent = t < 1.9 ? from.slice(0, Math.max(0, from.length - del)) : to.slice(0, add);
    put(chip, 552, mix(116, 254, go), 1, 0, ramp(t, 0.3, 0.8));
    chip.style.background = t > 5 ? "var(--mark)" : ""; chip.style.color = t > 5 ? "var(--ink)" : ""; chip.style.boxShadow = t > 4.4 ? "none" : "";
  },
  s4(t) {
    type($(".q"), "What’s open?", t, 0.6);
    [2.2, 3.4, 5.2].forEach((a, i) => rise($$(".brief > div")[i], t, a));
    type($(".a"), "1 yes, 2 later", t, 8, 12);
  },
  s5(t) {
    const letterIn = ramp(t, 0.2, 1), pack = smooth(t, 8.2, 9.2), away = smooth(t, 9.9, 11);
    const x = mix(630, 795, pack), y = mix(mix(760, 44, letterIn), 250, pack), s = mix(0.72, 0.28, pack), off = away * 900;
    put($(".plain"), x + off, y, s, 0, t < 4.6 ? 1 : 0);
    put($(".signed"), x + off, y, s, 0, t < 4.6 ? 0 : 1 - smooth(t, 9.1, 9.35));
    $(".signed").style.clipPath = "none";
    $("#envelope").style.cssText = \`opacity:\${ramp(t, 8.2, 8.8)};transform:translate(\${650 + off}px,\${mix(760, 330, pack)}px)\`;
    const show = (el, a, b) => { const p = ramp(t, a, a + 0.4) * (1 - smooth(t, b, b + 0.3)); el.style.opacity = p; el.style.transform = \`translateY(\${(1 - p) * 14}px)\`; };
    show($(".one"), 1.8, 4.5); show($(".two"), 5.5, 8);
    const c = $("#cursor"), a = smooth(t, 2.8, 3.8), away2 = smooth(t, 4.7, 5.2), b = smooth(t, 6.4, 7.3);
    const near = Math.max(a - away2, b), press = (at) => 1 - 0.18 * Math.max(0, 1 - Math.abs(t - at) / 0.15);
    put(c, mix(380, 145, near), mix(660, 543, near), press(4.2) * press(7.7), 0, ramp(t, 2.4, 2.8) * (1 - smooth(t, 8, 8.3)));
    $$(".ask .yes").forEach((e, i) => (e.style.transform = \`scale(\${press([4.2, 7.7][i])})\`));
  },
  s6(t) {
    const order = Object.keys(NODES), seen = {};
    order.forEach((id, i) => { const at = 0.3 + i * 0.22; seen[id] = at; const p = ramp(t, at, at + 0.5), [x, y] = NODES[id]; const g = $(\`[data-id="\${id}"]\`); g.setAttribute("transform", \`translate(\${x} \${y}) scale(\${p})\`); });
    $$("#s6 line").forEach((l) => {
      const [x, y] = NODES[l.dataset.a], [u, v] = NODES[l.dataset.b], p = ramp(t, Math.max(seen[l.dataset.a], seen[l.dataset.b]) + 0.2, Math.max(seen[l.dataset.a], seen[l.dataset.b]) + 0.8);
      l.setAttribute("x1", x); l.setAttribute("y1", y); l.setAttribute("x2", mix(x, u, p)); l.setAttribute("y2", mix(y, v, p));
      if (l.classList.contains("hotline")) l.classList.toggle("hot", t > 3.6);
    });
    rise($("#s6 .caption p"), t, 3.6);
  },
  s7(t) { rise($("#s7 .code"), t, 1.1); $$(".uses div").forEach((e, i) => rise(e, t, 0.7 + i * 1.1)); },
  s8(t) { rise($("#s8 img"), t, 0.1, 0.8); rise($("#s8 h2"), t, 0.2, 0.8); rise($$("#s8 p")[0], t, 0.7, 0.8); rise($$("#s8 p")[1], t, 1.1, 0.8); rise($$("#s8 p")[2], t, 1.5, 0.8); },
};
window.seek = (t) => {
  for (const [id, [from, to]] of Object.entries(SCENES)) {
    const el = $("#" + id), on = t >= from && t < to, first = id === "s1", last = id === "s8";
    el.style.display = on ? "" : "none";
    if (!on) continue;
    const fadeIn = first ? 1 : smooth(t, from, from + 0.35), fadeOut = first || last ? 1 : 1 - smooth(t, to - 0.35, to);
    el.style.opacity = Math.min(fadeIn, fadeOut);
    draw[id](t - from);
    const cap = el.querySelector(".caption h2"); if (cap) rise(cap, t - from, 0.15);
    const sub = el.querySelector(".caption p"); if (sub && id !== "s6") rise(sub, t - from, 0.45);
  }
  $("#note").style.opacity = t < 5 ? ramp(t, 0.5, 1) : 0;
};
seek(0);
</script></html>`;
}

export function icon(kind) {
  if (kind === "folder") return '<svg viewBox="0 0 24 28"><path d="M1 7a2 2 0 0 1 2-2h6l3 3h9a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2z" fill="var(--accent)"/></svg>';
  return `<svg viewBox="0 0 24 28"><path d="M3 1h12l6 6v20H3z" fill="#fffefb" stroke="#8b877c"/><text x="12" y="20" font-family="system-ui" font-size="7.5" font-weight="700" text-anchor="middle" fill="${kind === "pdf" ? "#b3261e" : "#5f5d55"}">${esc(kind.toUpperCase())}</text></svg>`;
}

export function cardHtml(theme) {
  return `<!doctype html><html lang="en" data-theme="${theme}"><meta charset="utf-8"><style>${tokens}${PILE_CSS}
body { margin: 0; width: 1200px; height: 630px; overflow: hidden; position: relative; background: var(--page); color: var(--ink); }
h1.t { position: absolute; left: 64px; top: 165px; width: 500px; margin: 0; font: 480 54px/1.08 var(--serif); letter-spacing: -.025em; }
p.t { position: absolute; left: 64px; top: 375px; width: 400px; margin: 0; font: 25px/1.45 var(--sans); color: var(--ink2); }
.brand { position: absolute; left: 64px; top: 62px; display: flex; align-items: center; gap: 14px; font: 560 32px/1 var(--serif); } .brand img { width: 62px; } .brand span { position: relative; top: 6px; }
</style><div class="brand"><img src="assets/logo.svg"><span>${NAME}</span></div><h1 class="t">Scared of your post?<br>Let ${NAME} handle&nbsp;it.</h1><p class="t">It handles your German paperwork: letters, bills, forms, appointments.</p>
<div style="position:absolute;transform:translate(545px,68px) scale(.47);transform-origin:0 0">${pileHtml()}</div></html>`;
}
