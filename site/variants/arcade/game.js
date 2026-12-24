// EINHUHN 3000. One canvas, no libraries. The world is H = 640 units high; a tall window shows more sky.
const $ = (s) => document.querySelector(s);
const cv = $("#screen"), g = cv.getContext("2d"), H = 640;
let W = 1280, unit = 1, sky0 = 0, PX = 210; // sky0: extra sky above, PX: where the chicken runs
const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
const rnd = (a, b) => a + Math.random() * (b - a), pick = (l) => l[Math.floor(Math.random() * l.length)];
const LOUD = 'Impact, "Haettenschweiler", "Arial Narrow Bold", "Arial Black", sans-serif';

const KINDS = {
  bill: { w: 88, h: 72, fill: "#fffaf0", from: "Stadtstrom", mark: "#e0394b", pts: 100, words: ["BEZAHLT!", "ZACK!"], facts: ["In real life: you get a payment code for your banking app."] },
  health: { w: 88, h: 72, fill: "#fffaf0", from: "Kasse Nord", mark: "#1c9c74", pts: 100, words: ["WIDERSPRUCH!", "NÖ!"], facts: ["In real life: it writes the objection, in German."] },
  rent: { w: 88, h: 72, fill: "#e9f3ff", from: "Beispiel Wohnen", mark: "#2f6fd0", pts: 100, words: ["ABGEHEFTET!", "KAWUMM!"], facts: ["In real life: it files the letter and remembers the deadline."] },
  tax: { w: 94, h: 78, fill: "#e6ded0", from: "Finanzamt", mark: "#2b2420", pts: 200, words: ["ELSTER THIS!", "ABGESETZT!"], facts: ["In real life: it fills in the ELSTER form. You press send."] },
  court: { w: 114, h: 92, fill: "#ffd21f", from: "Amtsgericht", mark: "#2b2420", pts: 500, words: ["FÖRMLICH ZERSTÖRT!", "EINSPRUCH!"], facts: ["The yellow one! In real life: open it, its date starts the deadline."] },
  junk: { w: 84, h: 66, fill: "#ffc2e2", from: "Schuhparadies", mark: "#c02a86", pts: 150, fly: true, words: ["ABBESTELLT!", "TSCHÜSS!"], facts: ["In real life: it unsubscribes you and clears the inbox."] },
};
const REASONS = { fall: ["Reason: you fell into the filing gap.", "Reason: gravity is not a valid excuse.", "Reason: fell short of the deadline."], hit: ["Reason: form 27b/6 is missing.", "Reason: please resubmit by fax.", "Reason: you opened it. Never open it alone.", "Reason: the responsible chicken is on holiday."] };

let mode = "demo"; // demo, play, paused, over
let s; // the state of one run

function reset() {
  s = { t: 0, x: 0, speed: 400, score: 0, combo: 0, lives: 3, y: 300, vy: 0, jumps: 0, held: false, ground: false, dash: 0, cool: 0, safe: 0, shake: 0, stop: 0, plats: [], foes: [], stamps: [], bits: [], pops: [], trail: [], why: "fall" };
  s.plats.push({ x: -200, w: 1500, y: 450, hue: 0 });
  while (s.plats.at(-1).x < 3200) grow();
}

function grow() {
  const last = s.plats.at(-1), v = s.speed;
  const ease = Math.min(1, s.plats.length < 4 && s.t === 0 ? 0 : s.t / 45); // 0 at the start, 1 when it gets serious
  const gap = v * rnd(0.26, 0.4 + 0.18 * ease), y = Math.max(290, Math.min(520, last.y + rnd(-60 - 35 * ease, 110))), w = rnd(2, 3.6) * v;
  const p = { x: last.x + last.w + gap, w: Math.round(w / 46) * 46, y, hue: Math.floor(rnd(0, 5)) };
  s.plats.push(p);
  // Stamps show the way over the gap.
  for (let i = 0; i < 5; i++) { const k = i / 4; s.stamps.push({ x: last.x + last.w - 30 + k * (gap + 60), y: Math.min(last.y, y) - 70 - Math.sin(k * Math.PI) * 95 }); }
  for (let x = p.x + v * 0.8; x < p.x + p.w - v * 0.45; x += v * rnd(1.35 - 0.4 * ease, 2 - 0.5 * ease)) {
    const late = s.t > 18, r = Math.random(), kind = r < 0.1 || (late && r < 0.2) ? "court" : r < 0.34 ? "junk" : r < 0.5 ? "tax" : pick(["bill", "health", "rent"]);
    s.foes.push({ kind, x, base: y, seed: rnd(0, 9), dead: false });
  }
}

// ---- Rules ----
const SIZE = 46;
function jump() {
  if (s.jumps >= 2) return;
  s.vy = s.jumps ? -760 : -860; s.jumps++; s.ground = false; s.held = true; blip("jump");
  for (let i = 0; i < 8; i++) s.bits.push({ x: s.x + PX - 10, y: s.y + 20, vx: rnd(-200, 40), vy: rnd(-40, 160), life: 0.5, c: "#fff", r: rnd(3, 7) });
}
function dash() {
  if (s.cool > 0) return;
  s.dash = 0.32; s.cool = 0.55; s.vy = 0; blip("dash");
}
function smash(f) {
  const k = KINDS[f.kind]; f.dead = true; s.combo++; s.cool = Math.min(s.cool, 0.1); s.jumps = Math.min(s.jumps, 1); s.dash = Math.max(s.dash, 0.14);
  const pts = k.pts * Math.min(s.combo, 9); s.score += pts; s.shake = f.kind === "court" ? 16 : 8; s.stop = calm ? 0 : f.kind === "court" ? 0.09 : 0.045; blip("smash");
  const y = foeY(f) + k.h / 2;
  for (let i = 0; i < 30; i++) s.bits.push({ x: f.x + k.w / 2, y, vx: rnd(-160, 720), vy: rnd(-560, 260), life: rnd(0.6, 1.3), c: pick([k.fill, k.fill, k.mark, "#ff4fa3", "#58f0d0", "#ffd21f"]), r: rnd(5, 14), paper: true, a: rnd(0, 6), va: rnd(-12, 12) });
  s.pops.push({ x: f.x, y: y - 40, text: pick(k.words), sub: `+${pts}${s.combo > 1 ? `  ×${Math.min(s.combo, 9)}` : ""}`, life: 1.1 });
  if (mode === "play") say(pick(k.facts));
}
function hurt(why) {
  s.lives--; s.combo = 0; s.why = why; s.shake = 20; blip("ouch");
  for (let i = 0; i < 26; i++) s.bits.push({ x: s.x + PX, y: Math.min(s.y, H - 40), vx: rnd(-420, 420), vy: rnd(-700, -60), life: 1.2, c: pick(["#d5dbea", "#9aa6c4", "#ff4fa3"]), r: rnd(6, 13), feather: true, a: rnd(0, 6), va: rnd(-6, 6) });
  if (s.lives <= 0 && mode === "play") return end();
  if (s.lives <= 0) s.lives = 3;
  s.safe = 2.2;
  if (why === "fall") {
    const p = s.plats.find((q) => q.x + q.w > s.x + PX + 260);
    s.x = Math.max(s.x, p.x - PX + 70); s.y = p.y - 260; s.vy = 0; s.jumps = 0; s.trail.length = 0;
  }
}
const foeY = (f) => { const k = KINDS[f.kind]; return k.fly ? f.base - 172 + Math.sin(s.t * 3 + f.seed) * 34 : f.base - k.h - 15; };

function robot() { // plays by itself behind the title
  const at = s.x + PX, p = s.plats.find((q) => at < q.x + q.w && at > q.x - 60);
  if (s.ground && p && p.x + p.w - at < s.speed * 0.1) jump();
  if (!s.ground && s.vy > 200 && s.jumps < 2 && (!p || s.y > p.y - 90)) jump();
  s.held = s.vy < -120;
  if (s.foes.some((f) => !f.dead && f.x - at > 0 && f.x - at < s.speed * 0.36 && Math.abs(foeY(f) + 25 - s.y) < 95) && p) dash();
}

function step(dt) {
  if (s.stop > 0) { s.stop -= dt; return; }
  s.t += dt; s.speed = Math.min(760, 380 + s.t * 4.5);
  if (mode === "demo") { s.speed = 430; robot(); }
  s.dash -= dt; s.cool -= dt; s.safe -= dt; s.shake *= 0.88;
  const dashing = s.dash > 0, before = s.y + SIZE;
  s.x += (s.speed + (dashing ? 620 : 0)) * dt; s.score += s.speed * dt * 0.05;
  if (!dashing) { s.vy += (s.held && s.vy < 0 ? 1750 : 2900) * dt; s.vy = Math.min(s.vy, 1200); s.y += s.vy * dt; }
  s.ground = false;
  const left = s.x + PX - 22, right = s.x + PX + 26;
  for (const p of s.plats) if (right > p.x && left < p.x + p.w && s.vy >= 0 && before <= p.y + 26 && s.y + SIZE >= p.y) { s.y = p.y - SIZE; s.vy = 0; s.ground = true; s.jumps = 0; }
  if (!s.ground && s.jumps === 0 && s.vy > 330) s.jumps = 1;
  for (const f of s.foes) {
    if (f.dead) continue;
    const k = KINDS[f.kind], fy = foeY(f), hit = right > f.x + 9 - (dashing ? 26 : 0) && left < f.x + k.w - 14 && s.y + SIZE - 5 > fy + 14 && s.y - SIZE + 14 < fy + k.h - 8;
    if (hit && dashing) smash(f);
    else if (hit && s.safe <= 0) { f.dead = true; hurt("hit"); if (mode === "over") return; }
    else if (f.x + k.w < s.x + PX - 160 && !f.passed) { f.passed = true; if (!f.dead) s.combo = 0; }
  }
  for (const c of s.stamps) if (!c.got && Math.hypot(c.x - s.x - PX, c.y - s.y) < 58) { c.got = true; s.score += 25; blip("stamp"); s.bits.push({ x: c.x, y: c.y, vx: 0, vy: -90, life: 0.5, c: "#ffd21f", r: 9 }); }
  if (s.y > H + 120) { hurt("fall"); if (mode === "over") return; }
  s.trail.unshift({ x: s.x + PX - 20, y: s.y + 4 }); if (s.trail.length > 46) s.trail.pop();
  decay(dt);
  while (s.plats.at(-1).x < s.x + W + 1200) grow();
  const gone = s.x - 500; s.plats = s.plats.filter((p) => p.x + p.w > gone); s.foes = s.foes.filter((f) => f.x > gone); s.stamps = s.stamps.filter((c) => c.x > gone && !c.got);
}
function decay(dt) {
  for (const b of s.bits) { b.life -= dt; b.x += b.vx * dt; b.y += b.vy * dt; b.vy += (b.feather ? 700 : 1100) * dt; if (b.feather) b.vx *= 0.97; b.a += (b.va || 0) * dt; }
  for (const p of s.pops) { p.life -= dt; p.y -= 70 * dt; }
  s.bits = s.bits.filter((b) => b.life > 0).slice(-240); s.pops = s.pops.filter((p) => p.life > 0);
}

// ---- Picture ----
const INK = "#1b0b3b", BINDERS = [["#c8321f", "#a32413"], ["#2a86e8", "#1b66ba"], ["#1c9c74", "#127656"], ["#7a3fc4", "#5d2b9b"], ["#e8791e", "#bd5c0c"]];
const RAINBOW = ["#ff3b4e", "#ff9a2e", "#ffe14a", "#4be08a", "#3fa7ff", "#a565ff"];
const box = (x, y, w, h, r, fill, line = 4) => { g.beginPath(); g.roundRect(x, y, w, h, r); if (fill) { g.fillStyle = fill; g.fill(); } if (line) { g.lineWidth = line; g.strokeStyle = INK; g.stroke(); } };
const disc = (x, y, r, fill, line = 4) => { g.beginPath(); g.arc(x, y, r, 0, 7); g.fillStyle = fill; g.fill(); if (line) { g.lineWidth = line; g.strokeStyle = INK; g.stroke(); } };
const shape = (pts, fill, line = 4) => { g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); g.fillStyle = fill; g.fill(); if (line) { g.lineWidth = line; g.lineJoin = "round"; g.strokeStyle = INK; g.stroke(); } };

function sky() {
  const top = g.createLinearGradient(0, -sky0, 0, H); top.addColorStop(0, "#2a0f63"); top.addColorStop(0.42, "#b02a8f"); top.addColorStop(0.72, "#ff6b7d"); top.addColorStop(1, "#ffb95e");
  g.fillStyle = top; g.fillRect(0, -sky0, W, H + sky0);
  g.fillStyle = "#fff"; for (let i = 0; i < 46; i++) { const x = (i * 197.3 - s.x * 0.015) % (W + 40); g.globalAlpha = 0.35 + 0.5 * Math.abs(Math.sin(s.t * 1.5 + i)); g.fillRect(x < 0 ? x + W + 40 : x, (i * 71) % (230 + sky0) - sky0, 3, 3); } g.globalAlpha = 1;
  const sx = W * 0.68, sun = g.createLinearGradient(0, 120, 0, 440); sun.addColorStop(0, "#fff3a0"); sun.addColorStop(1, "#ff4fa3");
  g.save(); g.beginPath(); g.arc(sx, 290, 160, 0, 7); g.clip(); g.fillStyle = sun; g.fillRect(sx - 160, 130, 320, 160); for (let i = 0; i < 8; i++) g.fillRect(sx - 160, 290 + i * 21, 320, 17 - i * 1.7); g.restore();
  // Berlin, far away
  const loop = 1500, off = (s.x * 0.08) % loop; g.fillStyle = "#7d1f86";
  for (let n = 0; n < 3; n++) { const o = n * loop - off;
    [[0, 90, 90], [90, 70, 140], [170, 110, 80], [290, 60, 170], [360, 130, 100], [640, 80, 120], [730, 120, 70], [860, 70, 160], [940, 140, 95], [1090, 60, 190], [1160, 150, 85], [1330, 80, 130], [1420, 80, 75]].forEach(([x, w, h]) => g.fillRect(o + x, H - 130 - h, w, h + 130));
    g.fillRect(o + 556, H - 420, 8, 300); g.fillRect(o + 558.5, H - 490, 3, 80); g.beginPath(); g.arc(o + 560, H - 385, 23, 0, 7); g.fill(); g.beginPath(); g.moveTo(o + 548, H - 130); g.lineTo(o + 556, H - 400); g.lineTo(o + 564, H - 400); g.lineTo(o + 572, H - 130); g.fill(); }
  // hills of unopened post
  const l2 = 900, o2 = (s.x * 0.22) % l2;
  for (let n = 0; n < 4; n++) for (let i = 0; i < 12; i++) { const x = n * l2 - o2 + i * 75, h = 70 + 60 * Math.sin(i * 1.05) ** 2; g.save(); g.translate(x, H - h); g.rotate(Math.sin(i * 7) * 0.35); g.fillStyle = i % 5 === 2 ? "#e8973a" : "#d95a93"; g.fillRect(-55, -30, 110, 74); g.strokeStyle = "#a43078"; g.lineWidth = 3; g.strokeRect(-55, -30, 110, 74); g.beginPath(); g.moveTo(-55, -30); g.lineTo(0, 12); g.lineTo(55, -30); g.stroke(); g.restore(); }
  const fog = g.createLinearGradient(0, H - 170, 0, H); fog.addColorStop(0, "#ff8fa000"); fog.addColorStop(1, "#ffd08a"); g.fillStyle = fog; g.fillRect(0, H - 170, W, 170);
}

function platform(p) {
  const n = p.w / 46, from = Math.max(0, Math.floor((s.x - p.x) / 46) - 1), to = Math.min(n, from + W / 46 + 3);
  for (let i = from; i < to; i++) {
    const x = p.x + i * 46, [c, d] = BINDERS[(i * 3 + p.hue + (i % 4)) % 5];
    box(x, p.y, 46, H - p.y + 30, 5, c); g.fillStyle = d; g.fillRect(x + 35, p.y + 4, 8, H - p.y);
    box(x + 8, p.y + 26, 25, 62, 2, "#fff6e6", 2.5); g.fillStyle = "#8b7fa8"; for (let l = 0; l < 4; l++) g.fillRect(x + 13, p.y + 36 + l * 12, l % 2 ? 11 : 15, 4);
    disc(x + 20, p.y + 112, 8, INK, 0);
  }
  g.fillStyle = "#ffffff59"; g.fillRect(p.x + 3, p.y + 3, p.w - 6, 6);
}

function letter(f) {
  const k = KINDS[f.kind], y = foeY(f), t = s.t * 9 + f.seed;
  g.save(); g.translate(f.x + k.w / 2, y + k.h / 2);
  if (k.fly) for (const d of [-1, 1]) { g.save(); g.scale(d, 1); g.translate(k.w / 2 - 4, -6); g.rotate(Math.sin(t * 1.6) * 0.6); shape([[0, 6], [18, -24], [30, -10], [44, -18], [46, 6], [32, 2], [18, 12]], "#5d2b9b"); g.restore(); }
  else { g.lineWidth = 6; g.lineCap = "round"; g.strokeStyle = INK; for (const d of [-1, 1]) { const a = Math.sin(t) * 7 * d; g.beginPath(); g.moveTo(d * k.w * 0.24, k.h / 2 - 2); g.lineTo(d * k.w * 0.24 + a, k.h / 2 + 13); g.lineTo(d * k.w * 0.24 + a - 8, k.h / 2 + 13); g.stroke(); } }
  g.rotate(Math.sin(t * 0.7) * 0.06);
  box(-k.w / 2, -k.h / 2, k.w, k.h, 4, k.fill);
  g.fillStyle = k.mark; g.font = `${Math.min(17, 190 / k.from.length)}px ${LOUD}`; g.textAlign = "center"; g.fillText(k.from, 0, -k.h / 2 + 18);
  const e = k.w * 0.19; for (const d of [-1, 1]) { disc(d * e, 4, k.w * 0.105, "#fff", 3); disc(d * e - 3, 5, 3.4, INK, 0); g.lineWidth = 4; g.beginPath(); g.moveTo(d * (e + 10), -10); g.lineTo(d * (e - 9), -3); g.stroke(); }
  const m = k.h * 0.32; shape([[-15, m - 5], [15, m - 5], [11, m + 6], [5, m - 1], [0, m + 6], [-5, m - 1], [-11, m + 6]], "#fff", 3);
  g.restore();
}

function chicken(x, y) {
  const run = s.ground ? s.t * 17 : 0, dashing = s.dash > 0;
  g.save(); g.translate(x, y); g.rotate(dashing ? 0.12 : Math.max(-0.3, Math.min(0.4, s.vy / 2400))); if (s.ground) g.translate(0, -Math.abs(Math.sin(run)) * 4);
  if (s.safe > 0 && Math.floor(s.t * 14) % 2) g.globalAlpha = 0.35;
  // legs: pistons
  g.lineCap = "round"; for (const [i, d] of [[0, 0], [1, Math.PI]]) { const a = s.ground ? Math.sin(run + d) * 17 : i ? -16 : 10, lift = s.ground ? Math.max(0, Math.cos(run + d)) * 9 : 9; for (const [w, c] of [[11, INK], [5, "#ffb53d"]]) { g.lineWidth = w; g.strokeStyle = c; g.beginPath(); g.moveTo(-6 + i * 12, 18); g.lineTo(-6 + i * 12 + a * 0.4, 30); g.lineTo(-4 + i * 12 + a, 43 - lift); g.lineTo(8 + i * 12 + a, 43 - lift); g.stroke(); } }
  // tail feathers in rainbow colours
  RAINBOW.slice(0, 4).forEach((c, i) => { g.save(); g.translate(-30, 0); g.rotate(-0.75 + i * 0.36 + Math.sin(s.t * 12 + i) * 0.08); box(-36, -7, 42, 14, 7, c, 3.5); g.restore(); });
  // body: riveted steel
  const steel = g.createLinearGradient(0, -30, 0, 30); steel.addColorStop(0, "#f4f7ff"); steel.addColorStop(0.55, "#aab6d4"); steel.addColorStop(1, "#7683a8");
  g.beginPath(); g.ellipse(-4, 2, 37, 27, -0.12, 0, 7); g.fillStyle = steel; g.fill(); g.lineWidth = 4.5; g.strokeStyle = INK; g.stroke();
  g.beginPath(); g.moveTo(8, -20); g.lineTo(18, -44); g.lineTo(42, -40); g.lineTo(33, 4); g.closePath(); g.fillStyle = steel; g.fill(); g.stroke();
  g.fillStyle = INK; for (const [a, b] of [[-28, 10], [-16, 20], [2, 23], [18, 16]]) { g.beginPath(); g.arc(a, b, 2.2, 0, 7); g.fill(); }
  // wing
  g.save(); g.translate(-8, -4); g.rotate(s.ground ? 0.15 + Math.sin(run) * 0.12 : Math.sin(s.t * 34) * 0.75); shape([[8, -7], [-27, -8], [-20, 0], [-30, 4], [-18, 9], [-24, 16], [6, 10]], "#dfe6f8"); g.restore();
  // head, comb, beak, wattle
  shape([[14, -58], [12, -72], [20, -66], [24, -76], [30, -66], [37, -70], [36, -56]], "#ff3b4e"); disc(29, -46, 18, steel, 4.5);
  shape([[44, -52], [66, -43], [44, -36]], "#ffb53d"); shape([[42, -35], [50, -28], [44, -18], [37, -27]], "#ff3b4e", 3.5);
  box(23, -55, 20, 13, 6, INK, 0); g.fillStyle = dashing ? "#ff3b4e" : "#58f0d0"; g.fillRect(31, -52, 9, 7);
  // the horn
  g.save(); g.translate(38, -60); g.rotate(0.75); shape([[-7, 2], [0, -44], [7, 2]], "#ffe14a"); g.lineWidth = 3; for (let i = 0; i < 3; i++) { g.beginPath(); g.moveTo(-6 + i * 1.7, -5 - i * 11); g.lineTo(5 - i * 1.7, -10 - i * 11); g.stroke(); } if (dashing) { g.fillStyle = "#fff"; g.translate(0, -48); g.rotate(s.t * 9); for (let i = 0; i < 4; i++) { g.rotate(Math.PI / 2); g.beginPath(); g.moveTo(-5, 0); g.lineTo(0, -26); g.lineTo(5, 0); g.fill(); } } g.restore();
  g.restore();
}

function draw() {
  g.setTransform(unit, 0, 0, unit, 0, sky0 * unit); sky();
  const j = calm ? 0 : s.shake; g.save(); g.translate(-s.x + rnd(-j, j), rnd(-j, j));
  for (const p of s.plats) if (p.x < s.x + W && p.x + p.w > s.x) platform(p);
  for (const c of s.stamps) { if (c.got || c.x > s.x + W + 40) continue; const q = Math.abs(Math.cos(s.t * 4 + c.x)) * 0.5 + 0.5; g.save(); g.translate(c.x, c.y); g.scale(q, 1); box(-12, -14, 24, 28, 2, "#ffe14a", 3.5); disc(0, 0, 5.5, "#ff4fa3", 0); g.restore(); }
  RAINBOW.forEach((c, i) => { g.beginPath(); s.trail.forEach((p, n) => { const y = p.y - 22 + i * 8 + Math.sin(n * 0.42 - s.t * 11) * Math.min(6, n * 0.4); n ? g.lineTo(p.x, y) : g.moveTo(p.x, y); }); g.lineWidth = s.dash > 0 ? 11 : 8.6; g.lineCap = "butt"; g.lineJoin = "round"; g.strokeStyle = c; g.stroke(); });
  for (const f of s.foes) if (!f.dead && f.x < s.x + W + 80 && f.x > s.x - 120) letter(f);
  chicken(s.x + PX, s.y);
  for (const b of s.bits) { g.save(); g.globalAlpha = Math.min(1, b.life * 2.5); g.translate(b.x, b.y); g.rotate(b.a || 0); g.fillStyle = b.c; if (b.paper) g.fillRect(-b.r, -b.r * 0.6, b.r * 2, b.r * 1.2); else { g.beginPath(); g.ellipse(0, 0, b.r, b.feather ? b.r * 0.4 : b.r, 0, 0, 7); g.fill(); } g.restore(); }
  g.textAlign = "center"; g.lineJoin = "round"; for (const p of s.pops) { g.globalAlpha = Math.min(1, p.life * 3); g.font = `italic 48px ${LOUD}`; g.lineWidth = 12; g.strokeStyle = INK; g.strokeText(p.text, p.x + 60, p.y); g.fillStyle = "#fff"; g.fillText(p.text, p.x + 60, p.y); g.font = `30px ${LOUD}`; g.lineWidth = 9; g.strokeText(p.sub, p.x + 60, p.y + 36); g.fillStyle = "#ffe14a"; g.fillText(p.sub, p.x + 60, p.y + 36); } g.globalAlpha = 1;
  g.restore();
  if (mode !== "demo") { g.translate(0, -sky0); g.textAlign = "left"; g.lineWidth = 9; g.strokeStyle = INK; g.font = `44px ${LOUD}`; const t = Math.floor(s.score).toLocaleString("en"); g.strokeText(t, 24, 56); g.fillStyle = "#fff"; g.fillText(t, 24, 56); for (let i = 0; i < 3; i++) { g.globalAlpha = i < s.lives ? 1 : 0.28; box(26 + i * 45, 74, 36, 25, 3, "#ffd21f", 3.5); g.beginPath(); g.moveTo(26 + i * 45, 75); g.lineTo(44 + i * 45, 89); g.lineTo(62 + i * 45, 75); g.stroke(); } g.globalAlpha = 1; }
}

// ---- Sound: a few oscillators ----
let ac, loud = false, beat = 0, nextBeat = 0;
function tone(f, to, dur, type = "square", vol = 0.06, at = 0) { const t = ac.currentTime + at, o = ac.createOscillator(), v = ac.createGain(); o.type = type; o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + dur); v.gain.setValueAtTime(vol, t); v.gain.exponentialRampToValueAtTime(0.0008, t + dur); o.connect(v).connect(ac.destination); o.start(t); o.stop(t + dur); }
function blip(k) { if (!loud || mode === "demo") return; ({ jump: () => tone(320, 760, 0.14), dash: () => tone(900, 160, 0.26, "sawtooth", 0.05), smash: () => { tone(200, 40, 0.24, "sawtooth", 0.13); tone(1400, 500, 0.1); }, stamp: () => tone(990, 1480, 0.08, "triangle", 0.08), ouch: () => tone(420, 60, 0.5, "sawtooth", 0.12) })[k](); }
function music() {
  if (!loud || mode !== "play") { nextBeat = 0; return; }
  if (!nextBeat || nextBeat < ac.currentTime) nextBeat = ac.currentTime + 0.05;
  while (nextBeat < ac.currentTime + 0.12) { const root = [220, 174.61, 261.63, 196][Math.floor(beat / 16) % 4], at = nextBeat - ac.currentTime; tone(root * [1, 1.5, 2, 3, 2, 1.5, 4, 3][beat % 8], root, 0.13, "triangle", 0.05, at); if (beat % 4 === 0) tone(root / 2, root / 2.1, 0.22, "sawtooth", 0.05, at); if (beat % 8 === 4) tone(2600, 300, 0.05, "square", 0.025, at); beat++; nextBeat += 0.125; }
}
function setLoud(on) { loud = on; if (on) { ac ??= new AudioContext(); ac.resume(); } $("#sound").textContent = `Sound: ${on ? "on" : "off"}`; $("#sound").setAttribute("aria-pressed", on); }

// ---- Around the game ----
let factTimer; function say(t) { $("#fact").textContent = t; clearTimeout(factTimer); factTimer = setTimeout(() => ($("#fact").textContent = ""), 3600); }
let bestScore = 0; try { bestScore = Number(localStorage.getItem("einhuhn")) || 0; } catch { /* private window */ }
function start(withSound) { if (withSound !== undefined) setLoud(withSound); reset(); mode = "play"; for (const id of ["title", "over", "paused"]) $(`#${id}`).hidden = true; document.activeElement?.blur(); if (matchMedia("(hover: none)").matches) say("Left: jump. Right: smash."); }
function end() {
  mode = "over"; const n = Math.floor(s.score), record = n > bestScore; if (record) { bestScore = n; try { localStorage.setItem("einhuhn", n); } catch { /* lasts for this visit */ } }
  $("#verdict").textContent = n > 12000 ? "GENEHMIGT!" : "ABGELEHNT"; $("#reason").textContent = n > 12000 ? "Approved! Nobody has seen this before. Please wait 6 to 8 weeks." : pick(REASONS[s.why]);
  $("#final").textContent = n.toLocaleString("en"); $("#best").textContent = record ? "New personal record!" : `Your record: ${bestScore.toLocaleString("en")}`; $("#fact").textContent = ""; $("#over").hidden = false; setTimeout(() => $("#again").focus({ preventScroll: true }), 500);
}
function pause(on) { if (on && mode === "play") { mode = "paused"; $("#paused").hidden = false; $("#resume").focus({ preventScroll: true }); } else if (!on && mode === "paused") { mode = "play"; $("#paused").hidden = true; } }

$("#play").onclick = () => start(); $("#loud").onclick = () => start(true); $("#again").onclick = () => start(); $("#resume").onclick = () => pause(false); $("#sound").onclick = (e) => { setLoud(!loud); e.currentTarget.blur(); };
const JUMP = ["Space", "ArrowUp", "KeyW", "KeyZ", "KeyY"], DASH = ["KeyX", "ArrowRight", "KeyD", "ShiftLeft", "ShiftRight"];
addEventListener("keydown", (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.code === "Escape" || e.code === "KeyP") return pause(mode === "play");
  if (mode !== "play" || !(JUMP.includes(e.code) || DASH.includes(e.code))) return;
  e.preventDefault(); if (e.repeat) return; JUMP.includes(e.code) ? jump() : dash();
});
addEventListener("keyup", (e) => { if (JUMP.includes(e.code)) s.held = false; });
cv.addEventListener("pointerdown", (e) => { if (mode !== "play") return; e.preventDefault(); const r = cv.getBoundingClientRect(); e.pointerType !== "mouse" && e.clientX > r.left + r.width / 2 ? dash() : e.button === 2 ? dash() : jump(); });
cv.addEventListener("pointerup", () => (s.held = false)); cv.addEventListener("contextmenu", (e) => mode === "play" && e.preventDefault());
document.addEventListener("visibilitychange", () => document.hidden && pause(true)); addEventListener("blur", () => pause(true));
let seen = true; new IntersectionObserver(([e]) => { seen = e.isIntersecting; if (!seen) pause(true); }, { threshold: 0.15 }).observe(cv);
$("#copy").onclick = async (e) => { const b = e.currentTarget; try { await navigator.clipboard.writeText($(".term code").textContent); b.textContent = "Copied"; } catch { getSelection().selectAllChildren($(".term code")); b.textContent = "Press ⌘C"; } setTimeout(() => (b.textContent = "Copy"), 2000); };

function fit() { const r = cv.getBoundingClientRect(), d = Math.min(2, devicePixelRatio || 1); cv.width = r.width * d; cv.height = r.height * d; unit = Math.min(cv.height / H, cv.width / 700); W = cv.width / unit; sky0 = cv.height / unit - H; PX = W < 900 ? 120 : 210; }
new ResizeObserver(() => { fit(); draw(); }).observe(cv);
fit(); reset(); if (calm) for (let i = 0; i < 150; i++) step(1 / 120);
let last = 0, rest = 0;
function frame(now) {
  requestAnimationFrame(frame); const dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (!seen || mode === "paused" || (mode === "demo" && calm)) return;
  rest += dt; while (rest >= 1 / 120) { mode === "over" ? decay(1 / 120) : step(1 / 120); rest -= 1 / 120; } music(); draw();
}
requestAnimationFrame(frame);
