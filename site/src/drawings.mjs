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

export function tree() {
  const G = "#3f7354";
  const deco = [[160, 142, 34, -8], [226, 168, 36, 9], [128, 226, 38, 6], [196, 238, 40, -5], [268, 246, 38, 11], [96, 330, 42, -9], [168, 338, 44, 6], [240, 334, 42, -4], [312, 344, 42, 8]];
  const lamps = [[200, 118], [182, 182], [244, 204], [152, 258], [234, 272], [118, 282], [292, 290], [130, 366], [206, 372], [282, 372]];
  return `<svg class="tannenbaum" viewBox="30 0 340 480" role="img" aria-label="A Christmas tree decorated with unopened letters. The envelope monster sits on top." stroke="${INK}" stroke-width="4" stroke-linejoin="round" stroke-linecap="round">
<rect x="180" y="384" width="40" height="52" fill="#7d5233"/>
<path d="M200 214 56 380Q92 400 128 384Q164 404 200 388Q236 404 272 384Q308 400 344 380z" fill="${G}"/><path d="M200 138 84 282Q114 298 142 284Q172 302 200 288Q228 302 258 284Q286 298 316 282z" fill="#498462"/><path d="M200 70 116 186Q140 200 162 188Q180 202 200 192Q220 202 238 188Q260 200 284 186z" fill="#559470"/>
<path d="M136 172Q200 206 262 160M106 268Q200 312 296 262M74 366Q200 408 324 362" fill="none" stroke="#f5c51f" stroke-width="3"/>
<g class="lamps" stroke-width="2.500">${lamps.map(([x, y], i) => `<circle cx="${x}" cy="${y}" r="6" fill="${["#f5c51f", "#c8321f", "#fffdf6"][i % 3]}"/>`).join("")}</g>
${deco.map(([x, y, w, r], i) => env(x, y, w, r, "#fffdf6", ["#a34a2b", "#2f6fb2", "#3f7354"][i % 3])).join("")}
<image href="assets/logo.svg" x="162" y="8" width="76" height="76"/>
<g><rect x="78" y="408" width="78" height="54" rx="3" fill="#c98f5a"/><path d="M78 428h78M117 408v54" stroke="#fffdf6" stroke-width="6" stroke-linecap="butt"/><rect x="78" y="408" width="78" height="54" rx="3" fill="none"/><rect x="236" y="418" width="92" height="44" rx="3" fill="#c8321f"/><path d="M282 418v44" stroke="#f5c51f" stroke-width="8" stroke-linecap="butt"/><rect x="236" y="418" width="92" height="44" rx="3" fill="none"/></g>${env(196, 446, 54, -6, "#f5c51f", INK)}
</svg>`;
}

/** Santa as a recruiting poster, pointing at you. */
export function poster() {
  const RED = "#c8321f", SKIN = "#f2c9a4", WHITE = "#fffdf6";
  return `<svg class="poster" viewBox="0 0 360 450" role="img" aria-label="A recruiting poster: Santa looks at you sternly and points his finger at you." stroke="${INK}" stroke-width="5" stroke-linejoin="round" stroke-linecap="round">
<rect x="4" y="4" width="352" height="442" rx="8" fill="#f3e3bd"/><rect x="18" y="18" width="324" height="414" rx="3" fill="none" stroke="${RED}" stroke-width="4"/>
<path d="M46 346Q48 238 130 226H230Q312 238 314 346z" fill="${RED}"/><path d="M180 240v106" stroke="${WHITE}" stroke-width="26" stroke-linecap="butt"/>
<path d="M116 122Q112 214 180 214Q248 214 244 122z" fill="${SKIN}"/>
<path d="M108 138Q92 238 180 276Q268 238 252 138Q240 170 216 168Q180 158 144 168Q120 170 108 138z" fill="${WHITE}"/><path d="M180 172Q150 158 128 184Q156 200 180 184Q204 200 232 184Q210 158 180 172z" fill="${WHITE}"/><path d="M168 203Q180 197 192 203" fill="none"/>
<circle cx="180" cy="163" r="13" fill="#e58f72"/><g fill="${INK}" stroke="none"><circle cx="152" cy="143" r="5.5"/><circle cx="208" cy="143" r="5.5"/></g><path d="M132 124 164 133M228 124 196 133" stroke="${WHITE}" stroke-width="12"/>
<path d="M108 100Q116 34 212 36Q276 44 282 104Q258 80 238 84L252 104z" fill="${RED}"/><circle cx="284" cy="112" r="14" fill="${WHITE}"/><rect x="98" y="92" width="164" height="27" rx="13.500" fill="${WHITE}"/>
<path d="M56 346Q44 288 92 276L142 300 132 346z" fill="${RED}"/><path d="M116 282 152 266 174 330 134 346z" fill="${WHITE}"/>
<g fill="${SKIN}"><path d="M150 268Q152 240 168 232Q184 230 180 250L178 272z"/><path d="M146 274Q170 256 214 262Q236 268 236 290L232 332Q196 350 158 338Q142 322 146 274z"/>
<rect x="196" y="262" width="54" height="25" rx="12.5"/><rect x="200" y="285" width="52" height="24" rx="12"/><rect x="198" y="307" width="46" height="23" rx="11.5"/>
<path d="M158 276Q176 262 198 274L212 300Q210 334 184 336Q156 334 154 306z"/><circle cx="184" cy="309" r="27"/></g><path d="M170 303Q174 292 186 291" fill="none" stroke="#fffdf6" stroke-width="6"/>
<rect x="18" y="344" width="324" height="88" fill="#f3e3bd" stroke="none"/><path d="M20 346h320" stroke="${RED}" stroke-width="4"/><text x="183" y="420" text-anchor="middle" font-size="88" letter-spacing="6" fill="${RED}">YOU</text>
</svg>`;
}
