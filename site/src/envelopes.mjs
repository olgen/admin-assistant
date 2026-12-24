// The pile of unopened envelopes, as HTML: the picture at the top of the site, on the
// preview card and in the film. All senders are invented. The yellow one is what
// Germans know from formal deliveries ("förmliche Zustellung"), often from a court.

import { esc } from "./letter.mjs";

// x, y: centre in the 1400 x 1060 picture; r: rotation. First is at the bottom.
const PILE = [
  { x: 430, y: 735, r: -16, paper: "#e9e4d8", back: true },
  { x: 990, y: 520, r: 17, paper: "#ece7dc", back: true },
  { x: 610, y: 845, r: 5, paper: "#efeae0", from: "Beitragsservice Musterland", color: "#54524c", to: "Anna Muster" },
  { x: 445, y: 295, r: 13, paper: "#f4f1ea", from: "Kasse Nord", color: "#1d6a5b", to: "Anna Muster" },
  { x: 965, y: 285, r: -10, paper: "#f6f3ec", from: "Finanzamt Musterstadt", color: "#33312c", to: "Muster Ventures UG", grey: true },
  { x: 390, y: 560, r: -8, paper: "#f5f2eb", from: "Beispiel Wohnen", color: "#2f4b7c", to: "Anna Muster" },
  { x: 1000, y: 800, r: -7, paper: "#f8f5ee", from: "stadtstrom", color: "#b3261e", to: "Anna Muster", stamp: "MAHNUNG" },
];
const COURT = { x: 705, y: 535, r: 4 };

const address = (to) => `${esc(to)}<br>Musterweg 1<br>12345 Musterstadt`;
const at = (e) => `transform:translate(${e.x}px,${e.y}px) rotate(${e.r}deg) translate(-50%,-50%)`;

function envelope(e) {
  if (e.back) return `<div class="env" style="${at(e)};--paper:${e.paper}"><svg viewBox="0 0 700 350"><path d="M0 0 318 196q32 20 64 0L700 0" fill="rgb(255 255 255/.35)" stroke="rgb(70 55 30/.28)" stroke-width="2"/><path d="M0 350 262 162M700 350 438 162" stroke="rgb(70 55 30/.14)" stroke-width="2" fill="none"/></svg></div>`;
  return `<div class="env" style="${at(e)};--paper:${e.paper}"><b style="color:${e.color}">${esc(e.from)}</b>
    <span class="post">DIALOGPOST<br>Musterpost</span>${e.stamp ? `<em>${e.stamp}</em>` : ""}
    <div class="win"${e.grey ? ' style="background:#e8e4da"' : ""}><small>${esc(e.from)} · 12345 Musterstadt</small>${address(e.to)}</div></div>`;
}

const court = `<div class="env court" style="${at(COURT)}"><strong>Förmliche Zustellung</strong>
  <p>Amtsgericht Musterstadt<br>Geschäftsnummer 12 C 345/27</p>
  <div class="win"><small>Amtsgericht Musterstadt · 12345 Musterstadt</small>${address("Anna Muster")}</div>
  <div class="served"><span>Zugestellt am</span><i>14.01.27</i><span>Unterschrift</span><i>K. Bote</i></div></div>`;

/** The yellow one comes last, on top. */
export const pileHtml = () => `<div class="pile">${PILE.map(envelope).join("")}${court}</div>`;

export const PILE_CSS = `
.pile { position: relative; width: 1400px; height: 1060px; font-family: "Helvetica Neue", Arial, sans-serif; color: #2b2822; }
.env { position: absolute; left: 0; top: 0; width: 700px; height: 350px; box-sizing: border-box; border-radius: 5px; background: linear-gradient(168deg, rgb(255 255 255/.55), transparent 45%, rgb(90 70 30/.07)), var(--paper); box-shadow: inset 0 0 0 1px rgb(80 65 35/.16), 0 2px 3px rgb(40 30 15/.22), 0 16px 30px rgb(40 30 15/.26); }
.env svg { position: absolute; inset: 0; }
.env > b { position: absolute; left: 44px; top: 34px; font-size: 27px; letter-spacing: -.02em; }
.env .post { position: absolute; right: 36px; top: 32px; padding: 9px 14px; border: 2px solid #6b675f; font-size: 13px; line-height: 1.35; color: #57534a; }
.env em { position: absolute; right: 52px; bottom: 56px; padding: 5px 16px; border: 4px solid #b3261e; border-radius: 5px; color: #b3261e; font: 800 33px/1.2 "Helvetica Neue", Arial, sans-serif; letter-spacing: .06em; transform: rotate(-9deg); opacity: .85; }
.env .win { position: absolute; left: 44px; bottom: 44px; width: 300px; height: 142px; box-sizing: border-box; padding: 20px 24px; border-radius: 9px; background: linear-gradient(115deg, rgb(255 255 255/.7) 30%, rgb(255 255 255/0) 31% 44%, rgb(255 255 255/.55) 45% 52%, rgb(255 255 255/0) 53%), #f7f5ef; box-shadow: inset 0 2px 5px rgb(50 40 20/.3), 0 1px 0 rgb(255 255 255/.8); font-size: 19px; line-height: 1.38; }
.env .win small { display: block; margin-bottom: 7px; font-size: 9.5px; color: #6b675f; }
.court { --paper: #f5c51f; width: 780px; height: 392px; background: linear-gradient(168deg, rgb(255 255 255/.32), transparent 45%, rgb(150 90 0/.14)), var(--paper); box-shadow: inset 0 0 0 1px rgb(120 80 0/.35), 0 3px 4px rgb(40 30 15/.28), 0 26px 46px rgb(40 30 15/.4); }
.court strong { position: absolute; left: 48px; top: 34px; font-size: 35px; letter-spacing: -.02em; }
.court p { position: absolute; left: 48px; top: 84px; margin: 0; font-size: 18px; line-height: 1.45; }
.court .served { position: absolute; right: 44px; bottom: 44px; width: 300px; font-size: 15px; } .court .served span { display: block; } .court .served i { display: block; height: 37px; margin-bottom: 14px; border-bottom: 2px solid #4d3b05; font: 31px/36px "Bradley Hand", cursive; color: #1c3f94; }
`;
