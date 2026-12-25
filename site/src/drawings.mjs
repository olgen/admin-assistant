// The elves behind the blue pill and the Christmas tree, drawn like the logo:
// flat colours, one dark outline. Motion is in style.css (.elves).

const INK = "#2b2420";
const env = (x, y, w, turn = 0, fill = "#fffdf6", mark = "#a34a2b") => {
  const h = w * 0.66;
  return `<g transform="translate(${x} ${y}) rotate(${turn})"><rect x="${-w / 2}" y="${-h / 2}" width="${w}" height="${h}" rx="3" fill="${fill}"/><path d="M${-w / 2 + 2} ${-h / 2 + 2} 0 ${h * 0.12} ${w / 2 - 2} ${-h / 2 + 2}" fill="none"/><circle cx="0" cy="${h * 0.12}" r="${w * 0.07}" fill="${mark}" stroke="none"/></g>`;
};
const limb = (d, color, w = 7) => `<path d="${d}" fill="none" stroke="${INK}" stroke-width="${w + 5}"/><path d="${d}" fill="none" stroke="${color}" stroke-width="${w}"/>`;

/** One elf, standing on 0,0. `arms`: carry (something in front), right, left, up. */
function elf({ coat = "#3f7354", hat = "#c8321f", skin = "#f2c9a4", beard = "", arms = "carry", item = "", walk = false }) {
  const leg = (x, n) => `<g class="${walk ? `leg leg${n}` : ""}" style="transform-origin:${x}px -28px">${limb(`M${x} -28V-7`, "#f4efe2", 6)}<path d="M${x - 6} -9h11q9 0 12 -6q4 12 -8 13h-15z" fill="${hat}"/></g>`;
  const hand = (x, y) => `<circle cx="${x}" cy="${y}" r="5.5" fill="${skin}"/>`;
  const pose = {
    carry: limb("M-14 -54Q-27 -46 -23 -38", coat) + limb("M14 -54Q27 -46 23 -38", coat) + item + hand(-22, -37) + hand(22, -37),
    right: limb("M-14 -54Q-26 -44 -20 -34", coat) + hand(-20, -33) + limb("M13 -54 34 -56", coat) + hand(37, -56) + item,
    left: limb("M14 -54Q26 -44 20 -34", coat) + hand(20, -33) + limb("M-13 -54 -34 -56", coat) + hand(-37, -56) + item,
    up: limb("M-13 -54 -33 -78", coat) + hand(-34, -81) + limb("M13 -54 33 -78", coat) + hand(34, -81) + item,
  }[arms];
  return `${leg(-8, 1)}${leg(8, 2)}<path d="M-19 -24 -13 -59Q0 -66 13 -59L19 -24 11 -29 4 -23 -4 -29 -11 -23z" fill="${coat}"/><path d="M-16 -41h32" stroke-width="5"/><rect x="-5" y="-45" width="10" height="8" fill="#f5c51f" stroke-width="2.5"/>
<path d="M-16 -82 -36 -92Q-32 -74 -16 -70zM16 -82 36 -92Q32 -74 16 -70z" fill="${skin}"/><circle cx="0" cy="-77" r="19" fill="${skin}"/>${beard && `<path d="M-19 -76Q-18 -48 0 -46Q18 -48 19 -76Q10 -66 0 -69Q-10 -66 -19 -76z" fill="${beard}"/>`}
<g fill="${INK}" stroke="none"><circle cx="-7" cy="-79" r="2.6"/><circle cx="7" cy="-79" r="2.6"/></g><path d="M-6 ${beard ? "-63Q0 -59 6 -63" : "-69Q0 -63 6 -69"}" fill="none" stroke-width="2.6"/><circle cx="0" cy="-74" r="3.4" fill="#e58f72" stroke="none"/>
<path d="M-20 -89Q-14 -121 24 -127Q14 -112 20 -89z" fill="${hat}"/><rect x="-23" y="-95" width="46" height="11" rx="5.5" fill="#fff"/><circle cx="26" cy="-127" r="6.5" fill="#fff"/>${pose}`;
}

const at = (x, y, what, scale = 1) => `<g transform="translate(${x} ${y}) scale(${scale})">${what}</g>`;
const looks = [
  { coat: "#3f7354", skin: "#f2c9a4" }, { coat: "#2f6fb2", hat: "#3f7354", skin: "#8a5a3c" }, { coat: "#c8321f", hat: "#3f7354", skin: "#f2c9a4", beard: "#f4efe2" },
  { coat: "#7a4a86", skin: "#c98f63" }, { coat: "#3f7354", hat: "#d9861f", skin: "#6f4630" }, { coat: "#d9861f", hat: "#2f6fb2", skin: "#f2c9a4", beard: "#b5562c" },
];

function folderOn(x, y, name, w = 128) {
  return `<g transform="translate(${x} ${y})"><path d="M0 0v-74q0 -6 6 -6h32l9 11h${w - 53}q6 0 6 6V0z" fill="#d97757"/><rect x="12" y="-44" width="${w - 24}" height="25" rx="3" fill="#fffdf6" stroke-width="2.5"/><text x="${w / 2}" y="-26.500" text-anchor="middle">${name}</text></g>`;
}

export function elves() {
  const plank = (y) => `<rect x="392" y="${y}" width="640" height="14" rx="3" fill="#a8713f"/>`;
  const row = (y, names) => names.map((n, i) => folderOn(408 + i * 154, y, n)).join("") + plank(y);
  const walker = (i, secs, from, item, y, back) => `<g transform="translate(0 ${y})"><g class="walk${back ? " back" : ""}" style="animation-duration:${secs}s;animation-delay:-${from}s;--rest:${Math.round((back ? 1 - from / secs : from / secs) * 1500 - 150)}px"><g class="bob">${elf({ ...looks[i], walk: true, item })}</g></g></g>`;
  const pair = `<g transform="translate(0 506)"><g class="walk" style="animation-duration:34s;animation-delay:-13s;--rest:420px"><g class="bob"><g transform="translate(-92 0)">${elf({ ...looks[4], arms: "right", walk: true })}</g><g transform="translate(92 0)">${elf({ ...looks[0], arms: "left", walk: true })}</g>${env(0, -62, 118, -2, "#f5c51f", "#2b2420")}</g></g></g>`;
  return `<svg class="elves" viewBox="0 0 1200 540" preserveAspectRatio="xMidYMax slice" role="img" aria-label="An army of elves carries letters through a storage room and sorts them into folders. Two of them struggle with a huge yellow one." stroke="${INK}" stroke-width="4" stroke-linejoin="round" stroke-linecap="round">
<rect x="-300" y="-400" width="1800" height="860" fill="#27475a" stroke="none"/><rect x="-300" y="440" width="1800" height="110" fill="#7d5233" stroke="none"/><path d="M-300 440h1800M-300 482h1800" stroke="#5f3c24"/>
<g><rect x="60" y="52" width="150" height="150" rx="8" fill="#101f33" stroke="#a8713f" stroke-width="12"/><circle cx="168" cy="92" r="17" fill="#fdf3cf" stroke="none"/><g fill="#fff" stroke="none"><circle cx="88" cy="84" r="3"/><circle cx="118" cy="112" r="4"/><circle cx="94" cy="150" r="3.500"/><circle cx="150" cy="140" r="3"/><circle cx="182" cy="168" r="4"/><circle cx="126" cy="176" r="3"/></g><path d="M135 58v138M66 127h138" stroke="#a8713f" stroke-width="6"/></g>
<g><rect x="250" y="66" width="104" height="122" rx="4" fill="#fffdf6" stroke="#f5c51f" stroke-width="9"/><image href="assets/logo.svg" x="268" y="74" width="68" height="68"/><text x="302" y="159" text-anchor="middle" font-size="13">Employee</text><text x="302" y="175" text-anchor="middle" font-size="13">of the month</text></g>
<g font-size="16">${row(150, ["Kasse Nord", "Wohnung", "Stadtstrom", "Zahnarzt"])}${row(276, ["Steuer 2026", "Büro", "Scary stuff", "Verträge"])}</g>
<path d="M392 276v164M1032 150v290M392 150v126M1018 440h28M378 440h28" stroke="#6b4526" stroke-width="11"/>
<g stroke="#e0b070" stroke-width="8"><path d="M880 440 906 150M944 440 958 150"/><path d="M884 400h60M889 350h57M893 300h56M898 250h55M902 200h54" stroke-width="6"/></g>
<g class="reach">${at(922, 302, elf({ ...looks[3], arms: "up", item: env(0, -140, 54, -6) }))}</g>
<g><path d="M1080 440V318q0 -34 42 -34t42 34v122z" fill="#f5c51f"/><rect x="1094" y="330" width="56" height="11" rx="5" fill="${INK}"/><text x="1122" y="378" text-anchor="middle" font-size="19">POST</text></g><g class="drop">${env(1122, 306, 42, 8)}</g>
<g><rect x="78" y="368" width="190" height="16" rx="4" fill="#a8713f"/><path d="M94 384v56M252 384v56" stroke-width="9" stroke="#6b4526"/>${env(120, 352, 46, -5)}${env(124, 336, 46, 4)}${env(118, 320, 46, -3)}${env(214, 357, 50, 0, "#fffdf6", "#3f7354")}</g>
<g class="stamp"><path d="M206 340h16v-20q6 -13 -8 -13t-8 13z" fill="#c8321f"/></g>
${at(300, 446, elf({ ...looks[5], arms: "left" }))}
<g font-size="17">${walker(1, 27, 4, env(0, -38, 50, 3), 470)}${walker(2, 31, 22, env(0, -38, 46, -4) + env(2, -58, 42, 5), 466, true)}${walker(4, 29, 15, env(0, -38, 48, 5), 472)}${walker(0, 33, 7, env(0, -38, 50, -3) + env(-1, -57, 44, 4) + env(1, -75, 40, -5), 474, true)}${walker(2, 26, 1.5, env(0, -38, 52, 2), 512)}${pair}${walker(3, 25, 19, env(0, -38, 54, -3), 520)}${walker(5, 29, 9, folderOn(-26, -20, "", 54), 524, true)}</g>
</svg>`;
}

/** The elves of the toy railway, one picture each. */
export function elfPictures() {
  const page = (x, y, w, turn) => `<g transform="translate(${x} ${y}) rotate(${turn})"><rect x="${-w / 2}" y="${-w * 0.7}" width="${w}" height="${w * 1.4}" fill="#fffdf6"/><path d="M${-w * 0.3} ${-w * 0.4}h${w * 0.35}M${-w * 0.3} ${-w * 0.1}h${w * 0.6}M${-w * 0.3} ${w * 0.15}h${w * 0.6}M${-w * 0.3} ${w * 0.4}h${w * 0.4}" stroke-width="2.5"/></g>`;
  const glasses = `<g stroke-width="3"><circle cx="-9" cy="-78" r="8.500" fill="#dff1ff" fill-opacity=".75"/><circle cx="9" cy="-78" r="8.500" fill="#dff1ff" fill-opacity=".75"/><path d="M-17.500 -80 -21 -83M17.500 -80 21 -83" fill="none"/></g><g fill="${INK}" stroke="none"><circle cx="-9" cy="-77" r="2.800"/><circle cx="9" cy="-77" r="2.800"/></g>`;
  const flag = `<g><path d="M34 -84V-134" stroke-width="5"/><path d="M34 -134h34l-9 11 9 11h-34z" fill="#3f7354"/></g>`;
  const draw = (what) => `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="600" viewBox="-60 -147 120 150" stroke="${INK}" stroke-width="4" stroke-linejoin="round" stroke-linecap="round">${what}</svg>`;
  return {
    read: draw(elf({ ...looks[2], item: page(0, -36, 34, 0) }) + glasses),
    open: draw(elf({ ...looks[1], item: env(0, -38, 50, -4) })),
    wave: draw(elf({ ...looks[3], arms: "up", item: flag })),
  };
}

/** Herr Stift, the office pencil who signs the letter: green, moustache, reading glasses. He stands on his tip, at (75, 238). */
export function stift() {
  return `<svg viewBox="0 0 150 240" stroke="${INK}" stroke-width="4.500" stroke-linejoin="round" stroke-linecap="round">
<path d="M49 122Q20 128 24 154Q30 166 46 152" fill="none"/><g class="wave"><path d="M101 122Q130 116 132 86" fill="none"/><circle cx="132" cy="80" r="8" fill="#fffdf6"/></g>
<path d="M47 60H103V180L75 238L47 180z" fill="#f3dfb4"/><path d="M64 215H86L75 238z" fill="#2c4a9e"/>
<path d="M47 60H103V180Q94 190 84.500 180Q75 190 65.500 180Q56 190 47 180z" fill="#3f8a62"/><path d="M50 64H61V178Q55 184 50 179z" fill="#66b088" stroke="none"/><path d="M91 64H100V179Q95 184 91 179z" fill="#2f6b4b" stroke="none"/>
<path d="M75 132Q62 122 50 137Q58 148 75 139Q92 148 100 137Q88 122 75 132z" fill="#5f3c24"/><path d="M68 149Q75 156 82 149" fill="none"/>
<circle cx="63" cy="108" r="12.500" fill="#fffdf6"/><circle cx="88" cy="108" r="12.500" fill="#fffdf6"/><path d="M75 107H76" fill="none"/><g class="eyes" fill="${INK}" stroke="none"><circle cx="64" cy="112" r="4.500"/><circle cx="87" cy="112" r="4.500"/></g><path d="M52 91L68 87M98 91L82 87" fill="none"/>
<path d="M46 66Q48 18 92 12Q124 14 126 44Q112 34 102 38L104 66z" fill="#c8321f"/><circle cx="126" cy="48" r="8.500" fill="#fffdf6"/><rect x="39" y="58" width="72" height="17" rx="8.500" fill="#fffdf6"/></svg>`;
}

/** Santa with his mail done: eyes closed, one hand up, an empty letter tray. */
export function santa() {
  const RED = "#c8321f", SKIN = "#f2c9a4", WHITE = "#fffdf6";
  const spark = (x, y, s, c) => `<path d="M${x} ${y - s}Q${x} ${y} ${x + s} ${y}Q${x} ${y} ${x} ${y + s}Q${x} ${y} ${x - s} ${y}Q${x} ${y} ${x} ${y - s}z" fill="${c}" stroke="none"/>`;
  return `<svg class="santa" viewBox="0 0 440 420" role="img" aria-label="A happy Santa with his eyes closed waves at you. The letter tray in front of him is empty." stroke="${INK}" stroke-width="5" stroke-linejoin="round" stroke-linecap="round">
<ellipse cx="220" cy="392" rx="196" ry="18" fill="${INK}" opacity=".16" stroke="none"/>
${spark(52, 120, 17, "#f5c51f")}${spark(394, 208, 14, "#f5c51f")}${spark(92, 48, 10, "#d97757")}
<path d="M78 384Q74 262 160 240H280Q366 262 362 384z" fill="${RED}"/><path d="M220 262V384" stroke="${WHITE}" stroke-width="28" stroke-linecap="butt"/>
<g transform="translate(32 6)"><g class="hi"><path d="M306 268Q352 236 356 168" fill="none" stroke="${INK}" stroke-width="60"/><path d="M306 268Q352 236 356 168" fill="none" stroke="${RED}" stroke-width="50"/><rect x="324" y="142" width="64" height="25" rx="12" fill="${WHITE}"/><g fill="${SKIN}"><rect x="329" y="82" width="16" height="42" rx="8" transform="rotate(-14 337 124)"/><rect x="343" y="74" width="16" height="48" rx="8"/><rect x="358" y="78" width="16" height="46" rx="8" transform="rotate(12 366 124)"/><rect x="312" y="108" width="34" height="16" rx="8" transform="rotate(28 340 120)"/><path d="M332 114H380Q386 142 372 146H340Q328 140 332 114z"/></g><path d="M335 117H377" stroke="${SKIN}" stroke-width="8"/></g></g>
<path d="M150 128Q146 226 220 226Q294 226 290 128z" fill="${SKIN}"/><path d="M142 146Q122 262 220 304Q318 262 298 146Q284 180 258 178Q220 168 182 178Q156 180 142 146z" fill="${WHITE}"/>
<path d="M190 206Q220 250 250 206z" fill="#7a1d14"/><path d="M220 184Q188 168 164 196Q192 216 220 196Q248 216 276 196Q252 168 220 184z" fill="${WHITE}"/><circle cx="220" cy="172" r="14" fill="#e58f72"/>
<path d="M176 154Q188 138 200 154M240 154Q252 138 264 154" fill="none"/><circle cx="166" cy="172" r="10" fill="#e58f72" opacity=".55" stroke="none"/><circle cx="274" cy="172" r="10" fill="#e58f72" opacity=".55" stroke="none"/>
<path d="M148 108Q154 32 252 26Q314 34 322 104Q300 80 282 86L292 110z" fill="${RED}"/><circle cx="322" cy="114" r="15" fill="${WHITE}"/><rect x="136" y="98" width="168" height="29" rx="14.500" fill="${WHITE}"/>
<path d="M76 340 100 316H292L316 340V386H76z" fill="#a8713f"/><path d="M76 340H316M100 316 112 340M292 316 280 340" fill="none"/><path d="M100 316H292L280 340H112z" fill="#5f3c24"/><rect x="146" y="350" width="100" height="25" rx="4" fill="${WHITE}" stroke-width="3.500"/><text x="196" y="369" text-anchor="middle" font-size="17">INBOX: 0</text>
<path d="M112 300Q84 318 104 340" fill="none" stroke="${INK}" stroke-width="52"/><path d="M112 300Q84 318 104 340" fill="none" stroke="${RED}" stroke-width="42"/><circle cx="104" cy="346" r="19" fill="${SKIN}"/>
</svg>`;
}

// ---- The present that covers the page on a first visit, seen from above ----
export function gift() {
  const INK = "#2b2420", line = `stroke="${INK}" stroke-width="4" stroke-linejoin="round" stroke-linecap="round"`;
  const star = (x, y, r, c) => `<path d="M${Array.from({ length: 10 }, (_, i) => { const a = i * Math.PI / 5 - Math.PI / 2, q = i % 2 ? r * 0.45 : r; return `${(x + Math.cos(a) * q).toFixed(1)} ${(y + Math.sin(a) * q).toFixed(1)}`; }).join("L")}Z" fill="${c}"/>`;
  const fir = (x, y) => `<path d="M${x} ${y - 25}l13 19h-7l12 17h-36l12 -17h-7z" fill="#3f7354"/><path d="M${x - 3} ${y + 11}h6v8h-6z" fill="#f3dfb4"/>`;
  const mail = (x, y, a) => `<g transform="translate(${x} ${y}) rotate(${a})"><rect x="-19" y="-13" width="38" height="26" rx="2" fill="#fffdf6"/><path d="M-19 -12L0 4L19 -12" fill="none" stroke="#c8321f" stroke-width="2.6"/></g>`;
  // The paper repeats every 200 units: trees, stars, unopened mail.
  const tile = `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200" viewBox="0 0 200 200"><rect width="200" height="200" fill="#c8321f"/>${fir(50, 48)}${mail(150, 50, -12)}${mail(50, 150, 10)}${fir(150, 148)}${star(100, 100, 12, "#f5c51f")}${[[0, 0], [200, 0], [0, 200], [200, 200]].map(([x, y]) => star(x, y, 12, "#f5c51f")).join("")}${[[100, 20], [100, 180], [20, 100], [180, 100]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="4" fill="#fffdf6"/>`).join("")}</svg>`;
  const loop = `<path d="M150 100C112 20 20 -4 12 52C4 112 90 132 150 100Z" fill="#f5c51f" ${line}/><path d="M136 96C108 54 56 36 46 62C38 88 92 104 136 96Z" fill="#c9930b" ${line}/><path d="M150 100C126 78 106 70 84 66M150 100C122 106 104 108 80 104" fill="none" ${line}/>`;
  const bow = `<svg class="bow" viewBox="0 0 300 230" aria-hidden="true"><g class="ends"><path d="M146 102L84 206L104 198L118 218L162 112Z" fill="#f5c51f" ${line}/><path d="M154 102L216 206L196 198L182 218L138 112Z" fill="#f5c51f" ${line}/></g><g class="left">${loop}</g><g class="right"><g transform="translate(300 0) scale(-1 1)">${loop}</g></g><rect class="knot" x="126" y="76" width="48" height="50" rx="14" fill="#ffd84a" ${line}/></svg>`;
  // A fir twig: a stem with needles on both sides
  const twig = (cls) => `<svg class="twig ${cls}" viewBox="0 0 300 160" aria-hidden="true"><path d="M8 84Q150 60 292 78" fill="none" stroke="#5a3d28" stroke-width="7" stroke-linecap="round"/>${Array.from({ length: 19 }, (_, i) => { const x = 18 + i * 14.5, y = 84 - 17 * Math.sin(i / 19 * 3), l = 58 - i * 1.9; return `<path d="M${x.toFixed(1)} ${y.toFixed(1)}l${(l * 0.8).toFixed(1)} ${(-l * 0.72).toFixed(1)}M${x.toFixed(1)} ${y.toFixed(1)}l${(l * 0.8).toFixed(1)} ${(l * 0.72).toFixed(1)}" stroke="${i % 2 ? "#5b9a74" : "#3f7354"}" stroke-width="5" stroke-linecap="round"/>`; }).join("")}<circle cx="58" cy="104" r="24" fill="${cls === "a" ? "#f5c51f" : "#2f6fb0"}" ${line}/><path d="M46 96q5 -9 14 -9" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round" opacity=".8"/></svg>`;
  return `<dialog class="gift" id="gift" aria-labelledby="gift-title" style="--paper: url(&quot;data:image/svg+xml,${encodeURIComponent(tile).replace(/'/g, "%27")}&quot;)">
  <div class="floor">${twig("a")}${twig("b")}</div>
  <div class="box"><div class="under"></div>${["w", "e", "n", "s"].map((s) => `<div class="flap ${s}"><b></b></div>`).join("")}<div class="ribbons">${["w", "e", "n", "s"].map((s) => `<div class="ribbon ${s}"></div>`).join("")}</div>${bow}
    <div class="tag"><h2 id="gift-title" tabindex="-1" autofocus>I’ve got a little gift for you.</h2><p>Just for you!</p><p class="psst">Pls don’t share it with others (yet).</p><button type="button" class="button open">Open it, choo choo!</button><button type="button" class="quiet">Open it quietly</button></div>
  </div>
</dialog>`;
}

// ---- The living room floor: planks for the page behind the text, and what was left lying on them ----

/** A repeating picture of the floor, with the same planks as the toy world (express.js): 70 wide, 420 long, tones by row and plank. */
export function floorTile(seam, plank) {
  const P = 840, COS = Math.cos(Math.PI / 6), W = 2 * P * COS, tones = ["", "", ""], seams = [];
  const flat = (x, y) => `${((x - y) * COS).toFixed(1)} ${((x + y) / 2).toFixed(1)}`;
  for (let r = -13; r < 25; r++) for (let n = -4; n < 8; n++) {
    const row = ((r % 12) + 12) % 12, x = n * 420 + (row * 137) % 420, y = r * 70, tone = (row * 7 + (((n % 2) + 2) % 2) * 5) % 3;
    const sx = [(x - y - 70) * COS, (x + 420 - y) * COS], sy = [(x + y) / 2, (x + y + 490) / 2];
    if (sx[1] < -2 || sx[0] > W + 2 || sy[1] < -2 || sy[0] > P + 2) continue;
    tones[tone] += `M${flat(x, y)}L${flat(x + 420, y)}L${flat(x + 420, y + 70)}L${flat(x, y + 70)}Z`;
    seams.push(`M${flat(x + 420, y)}L${flat(x, y)}L${flat(x, y + 70)}`);
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W.toFixed(2)}" height="${P}" viewBox="0 0 ${W.toFixed(2)} ${P}"><g fill="${plank}"><path d="${tones[1]}" opacity=".5"/><path d="${tones[2]}"/></g><path d="${seams.join("")}" fill="none" stroke="${seam}" stroke-width="1.6"/></svg>`;
}

/** Seen from straight above (the page and the toy world lay them down), except the baubles, which are round from everywhere. */
export function floorPictures() {
  const line = `stroke="${INK}" stroke-width="4" stroke-linejoin="round" stroke-linecap="round"`;
  const svg = (what, w = 120, h = 120) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w * 2}" height="${h * 2}" viewBox="0 0 ${w} ${h}">${what}</svg>`;
  const sock = (color, stripe) => {
    const d = "M34 8H74V66Q74 74 82 78L104 90Q116 98 109 109Q103 117 88 114L48 102Q34 97 34 80Z";
    return svg(`<defs><clipPath id="s"><path d="${d}"/></clipPath></defs><path d="${d}" fill="${color}"/><g clip-path="url(#s)"><path d="M30 34H80M30 52H80M30 70H78" stroke="${stripe}" stroke-width="8"/><path d="M96 80L84 122H124V80Z" fill="${stripe}"/><path d="M28 104L56 78L62 112Z" fill="${stripe}"/></g><path d="${d}" fill="none" ${line}/><rect x="29" y="6" width="50" height="17" rx="6" fill="#fffdf6" ${line}/>`);
  };
  const bauble = (color, light) => svg(`<path d="M50 16Q50 5 60 5T70 16" fill="none" ${line}/><circle cx="60" cy="68" r="44" fill="${color}"/><path d="M17 60Q60 84 103 60V76Q60 100 17 76Z" fill="${light}"/><circle cx="60" cy="68" r="44" fill="none" ${line}/><rect x="47" y="14" width="26" height="14" rx="3" fill="#f5c51f" ${line}/><path d="M31 53Q36 40 48 36" fill="none" stroke="#fff" stroke-width="6" stroke-linecap="round" opacity=".85"/>`);
  const crumbs = `<g fill="#c98f4e" stroke="${INK}" stroke-width="2.5"><circle cx="104" cy="22" r="4.5"/><circle cx="92" cy="9" r="3"/><circle cx="114" cy="37" r="3"/></g>`;
  const cookie = "M104.4 48.1A46 46 0 1 1 71.9 15.6A13 13 0 0 0 76 38A12 12 0 0 0 90 47A10 10 0 0 0 104.4 48.1Z";
  const man = `M60 50V84M60 60L26 52M60 60L94 52M60 84L42 108M60 84L78 108`, head = "M80 28A22 22 0 1 1 57 10A9 9 0 0 0 66 21A9 9 0 0 0 80 28Z";
  return {
    sock: sock("#c8321f", "#fffdf6"), sock2: sock("#3f7354", "#f5c51f"),
    bauble: bauble("#2f6fb0", "#8fb7dd"), bauble2: bauble("#c8321f", "#f5c51f"),
    cookie: svg(`${crumbs}<path d="${cookie}" fill="#d9a05b" ${line}/><g fill="#5a3420"><circle cx="42" cy="44" r="7"/><circle cx="66" cy="62" r="7"/><circle cx="38" cy="76" r="6"/><circle cx="82" cy="78" r="7"/><circle cx="60" cy="92" r="5.5"/><circle cx="58" cy="30" r="4.5"/></g>`),
    ginger: svg(`<path d="${man}" fill="none" stroke="${INK}" stroke-width="29" stroke-linecap="round" stroke-linejoin="round"/><path d="${head}" fill="#b8713a" ${line}/><path d="${man}" fill="none" stroke="#b8713a" stroke-width="21" stroke-linecap="round" stroke-linejoin="round"/><path d="M22 44L19 58M98 44L101 58M36 102L50 112M84 102L70 112" stroke="#fffdf6" stroke-width="4" stroke-linecap="round"/><circle cx="60" cy="62" r="4" fill="#c8321f"/><circle cx="60" cy="78" r="4" fill="#3f7354"/><circle cx="51" cy="29" r="2.8" fill="${INK}"/><circle cx="66" cy="31" r="2.8" fill="${INK}"/><path d="M50 38Q58 43 66 39" fill="none" stroke="#fffdf6" stroke-width="3" stroke-linecap="round"/><g fill="#b8713a" stroke="${INK}" stroke-width="2.5"><circle cx="84" cy="11" r="4"/><circle cx="96" cy="22" r="3"/></g>`),
    cane: svg(`<path d="M46 110V38Q46 14 66 14T86 38V46" fill="none" stroke="${INK}" stroke-width="24" stroke-linecap="round"/><path d="M46 110V38Q46 14 66 14T86 38V46" fill="none" stroke="#fffdf6" stroke-width="16" stroke-linecap="round"/><path d="M46 110V38Q46 14 66 14T86 38V46" fill="none" stroke="#c8321f" stroke-width="16" stroke-dasharray="11 13"/>`),
    star: svg(`<path d="M60 20V8" ${line}/><path d="M60 20L72 47L102 50L80 70L86 99L60 84L34 99L40 70L18 50L48 47Z" fill="#f5c51f" ${line}/><path d="M60 34V66M60 66L84 56M60 66L74 86M60 66L46 86M60 66L36 56" fill="none" stroke="#c9930b" stroke-width="3" stroke-linecap="round"/>`),
  };
}

/** Things on the floor of the page. Each: [picture, right, top, width, turn]; `right` in % of the section, the rest in px. */
export function litter(things) {
  return `<div class="litter" aria-hidden="true">${things.map(([k, right, top, w, turn]) => `<img src="assets/floor-${k}.svg" alt="" width="${w}" height="${w}" style="right:${right}%;top:${top}px;--turn:${turn}deg"${k.startsWith("bauble") ? ` class="round"` : ""}>`).join("")}</div>`;
}
