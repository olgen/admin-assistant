// "Dash to Dealefeld": the train jumps over gaps and dashes through scary letters.
// One canvas, no libraries. The world is H = 640 units high; a tall window shows more sky.
(() => {
  const $ = (q) => document.querySelector(q), stage = $("#game");
  if (!stage) return;
  const cv = stage.querySelector("canvas"), g = cv.getContext("2d"), H = 640;
  let W = 1280, unit = 1, sky0 = 0, PX = 330; // sky0: extra sky above, PX: where the engine runs
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const rnd = (a, b) => a + Math.random() * (b - a), pick = (l) => l[Math.floor(Math.random() * l.length)];
  const LOUD = '800 SIZEpx "Source Serif 4 Site", Georgia, serif', font = (n) => (g.font = LOUD.replace("SIZE", n));

  const KINDS = {
    bill: { w: 92, h: 70, fill: "#fffdf6", from: "stadtstrom", mark: "#b3261e", pts: 100, words: ["Paid!", "Bezahlt!"], fact: "In real life it gives you a QR code for your banking app." },
    health: { w: 92, h: 70, fill: "#fffdf6", from: "Kasse Nord", mark: "#1d6a5b", pts: 100, words: ["Objection!", "Nope!"], fact: "In real life it writes the objection, in German." },
    rent: { w: 92, h: 70, fill: "#eaf1fb", from: "Beispiel Wohnen", mark: "#2f4b7c", pts: 100, words: ["Filed!", "Abgeheftet!"], fact: "In real life it files the letter and remembers the deadline." },
    tax: { w: 96, h: 76, fill: "#e6ded0", from: "Finanzamt", mark: "#33312c", pts: 200, words: ["Declared!", "Deducted!"], fact: "In real life it fills in the ELSTER form. You press send." },
    court: { w: 114, h: 90, fill: "#f5c51f", from: "Amtsgericht", mark: "#2b2420", pts: 500, words: ["Einspruch!", "Case closed!"], fact: "The yellow one! In real life: open it. The date on it starts the deadline." },
    junk: { w: 86, h: 64, fill: "#ffc9dc", from: "Schuhparadies", mark: "#a32a6c", pts: 150, fly: true, words: ["Unsubscribed!", "Bye, shoes!"], fact: "In real life it unsubscribes you from the shoe shop." },
  };
  const REASONS = {
    fall: ["Reason: missing track.", "Reason: the train left without its rails.", "Reason: gap in the paperwork."],
    hit: ["Reason: delay caused by an earlier letter.", "Reason: form 27b/6 is missing.", "Reason: signal failure near Bielefeld.", "Reason: letter on the line."],
  };
  const SIGNS = ["Dealefeld 3 km", "Dealefeld 2 km", "Dealefeld 1 km", "You just missed it", "It doesn’t exist"];

  let mode = "demo"; // demo, play, paused, over
  let s; // the state of one run
  function reset() {
    s = { t: 0, x: 0, speed: 400, score: 0, combo: 0, lives: 3, y: 300, vy: 0, jumps: 0, held: false, ground: false, dash: 0, cool: 0, safe: 0, shake: 0, stop: 0, plats: [], foes: [], stamps: [], bits: [], pops: [], trail: [], puff: 0, made: 0, why: "fall", fact: "" };
    s.plats.push({ x: -400, w: 1748, y: 450, hue: 0, sign: "Bad Scannen" });
    while (s.plats.at(-1).x < 3200) grow();
  }
  function grow() {
    const last = s.plats.at(-1), v = s.speed;
    const ease = s.plats.length < 4 && s.t === 0 ? 0 : Math.min(1, s.t / 45); // 0 at the start, 1 when it gets serious
    const gap = v * rnd(0.26, 0.4 + 0.18 * ease), y = Math.max(300, Math.min(510, last.y + rnd(-60 - 35 * ease, 110)));
    const p = { x: last.x + last.w + gap, w: Math.round(rnd(2, 3.6) * v / 76) * 76, y, hue: Math.floor(rnd(0, 5)) };
    if (++s.made % 3 === 0) p.sign = SIGNS[(s.made / 3 - 1) % SIGNS.length];
    s.plats.push(p);
    // Stars show the way over the gap.
    for (let i = 0; i < 5; i++) { const k = i / 4; s.stamps.push({ x: last.x + last.w - 30 + k * (gap + 60), y: Math.min(last.y, y) - 70 - Math.sin(k * Math.PI) * 95 }); }
    for (let x = p.x + v * 0.8; x < p.x + p.w - v * 0.45; x += v * rnd(1.35 - 0.4 * ease, 2 - 0.5 * ease)) {
      const late = s.t > 18, r = Math.random(), kind = r < 0.1 || (late && r < 0.2) ? "court" : r < 0.34 ? "junk" : r < 0.5 ? "tax" : pick(["bill", "health", "rent"]);
      s.foes.push({ kind, x, base: y, seed: rnd(0, 9), dead: false });
    }
  }

  // ---- Rules ----
  const SIZE = 46, STEAM = ["#ff6b6b", "#ffb347", "#ffe66d", "#7be0a4", "#74b9ff", "#c39bff"];
  function jump() {
    if (s.jumps >= 2) return;
    s.vy = s.jumps ? -760 : -860; s.jumps++; s.ground = false; s.held = true; blip("jump");
    for (let i = 0; i < 9; i++) s.bits.push({ x: s.x + PX + rnd(-50, 40), y: s.y + 40, vx: rnd(-200, 60), vy: rnd(-40, 140), life: 0.5, c: "#fff", r: rnd(3, 8) });
  }
  function dash() {
    if (s.cool > 0) return;
    s.dash = 0.32; s.cool = 0.55; s.vy = 0; blip("dash");
    s.pops.push({ x: s.x + PX + 70, y: s.y - 96, text: "Chooo!", life: 0.8, choo: true });
    for (let i = 0; i < 16; i++) s.bits.push({ x: s.x + PX + 34, y: s.y - 52, vx: rnd(-60, 420), vy: rnd(-330, -60), life: rnd(0.5, 1), c: STEAM[i % 6], r: rnd(8, 17), steam: true });
  }
  function smash(f) {
    const k = KINDS[f.kind]; f.dead = true; s.combo++; s.cool = Math.min(s.cool, 0.1); s.jumps = Math.min(s.jumps, 1); s.dash = Math.max(s.dash, 0.14); s.fact = k.fact;
    const pts = k.pts * Math.min(s.combo, 9); s.score += pts; s.shake = f.kind === "court" ? 14 : 7; s.stop = calm ? 0 : f.kind === "court" ? 0.08 : 0.04; blip("smash");
    const y = foeY(f) + k.h / 2;
    for (let i = 0; i < 28; i++) s.bits.push({ x: f.x + k.w / 2, y, vx: rnd(-160, 720), vy: rnd(-560, 260), life: rnd(0.6, 1.3), c: pick([k.fill, k.fill, k.mark, "#c8321f", "#3f7354", "#f5c51f"]), r: rnd(5, 13), paper: true, a: rnd(0, 6), va: rnd(-12, 12) });
    s.pops.push({ x: f.x + 250, y: y - 60, text: pick(k.words), sub: `+${pts}${s.combo > 1 ? `  ×${Math.min(s.combo, 9)}` : ""}`, life: 1.1 });
  }
  function hurt(why) {
    s.lives--; s.combo = 0; s.why = why; s.shake = 18; blip("ouch");
    for (let i = 0; i < 24; i++) s.bits.push({ x: s.x + PX, y: Math.min(s.y, H - 40), vx: rnd(-420, 420), vy: rnd(-700, -60), life: 1.2, c: pick(["#fffdf6", "#c8321f", "#f5c51f"]), r: rnd(5, 11), paper: true, a: rnd(0, 6), va: rnd(-6, 6) });
    if (s.lives <= 0 && mode === "play") return end();
    if (s.lives <= 0) s.lives = 3;
    s.safe = 2.2;
    if (why === "fall") {
      const p = s.plats.find((q) => q.x + q.w > s.x + PX + 260);
      s.x = Math.max(s.x, p.x - PX + 70); s.y = p.y - 260; s.vy = 0; s.jumps = 0; s.trail.length = 0;
    }
  }
  const foeY = (f) => { const k = KINDS[f.kind]; return k.fly ? f.base - 172 + Math.sin(s.t * 3 + f.seed) * 34 : f.base - k.h - 13; };

  function robot() { // drives by itself behind the title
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
      const k = KINDS[f.kind], fy = foeY(f), hit = right + 16 > f.x + 9 - (dashing ? 26 : 0) && left < f.x + k.w - 14 && s.y + SIZE - 5 > fy + 14 && s.y - SIZE + 14 < fy + k.h - 8;
      if (hit && dashing) smash(f);
      else if (hit && s.safe <= 0) { f.dead = true; hurt("hit"); if (mode === "over") return; }
      else if (f.x + k.w < s.x + PX - 160 && !f.passed) { f.passed = true; s.combo = 0; }
    }
    for (const c of s.stamps) if (!c.got && Math.hypot(c.x - s.x - PX, c.y - s.y) < 60) { c.got = true; s.score += 25; blip("star"); s.bits.push({ x: c.x, y: c.y, vx: 0, vy: -90, life: 0.5, c: "#ffe66d", r: 9 }); }
    if (s.y > H + 120) { hurt("fall"); if (mode === "over") return; }
    s.trail.unshift({ x: s.x + PX, y: s.y }); if (s.trail.length > 170) s.trail.pop();
    if ((s.puff -= dt) < 0) { s.puff = 0.13; s.bits.push({ x: s.x + PX + 34, y: s.y - 56, vx: s.speed * 0.55, vy: -90, life: 0.9, c: "#ffffffcc", r: rnd(7, 11), steam: true }); }
    decay(dt);
    while (s.plats.at(-1).x < s.x + W + 1200) grow();
    const gone = s.x - 700; s.plats = s.plats.filter((p) => p.x + p.w > gone); s.foes = s.foes.filter((f) => f.x > gone); s.stamps = s.stamps.filter((c) => c.x > gone && !c.got);
  }
  function decay(dt) {
    for (const b of s.bits) { b.life -= dt; b.x += b.vx * dt; b.y += b.vy * dt; if (b.steam) { b.vx *= 0.985; b.vy *= 0.99; b.r += 13 * dt; } else b.vy += 1100 * dt; if (b.a !== undefined) b.a += b.va * dt; }
    for (const p of s.pops) { p.life -= dt; p.y -= 60 * dt; if (p.choo) p.x += s.speed * dt * 0.8; }
    s.bits = s.bits.filter((b) => b.life > 0).slice(-240); s.pops = s.pops.filter((p) => p.life > 0);
  }

  // ---- Picture ----
  const INK = "#2b2420", RED = "#c8321f", GREEN = "#3f7354", YELLOW = "#f5c51f", WOOD = "#d8a468", GIFTS = [["#c8321f", "#ffe0a0"], ["#3f7354", "#ffc9dc"], ["#2f6fb0", "#fffdf6"], ["#d97757", "#fffdf6"], ["#7a55a8", "#ffe66d"]];
  const paint = (fill, line) => { if (fill) { g.fillStyle = fill; g.fill(); } if (line) { g.lineWidth = line; g.lineJoin = "round"; g.strokeStyle = INK; g.stroke(); } };
  const box = (x, y, w, h, r, fill, line = 3.5) => { g.beginPath(); g.roundRect(x, y, w, h, r); paint(fill, line); };
  const disc = (x, y, r, fill, line = 3.5) => { g.beginPath(); g.arc(x, y, r, 0, 7); paint(fill, line); };
  const shape = (pts, fill, line = 3.5) => { g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); paint(fill, line); };
  const wrap = (v, n) => ((v % n) + n) % n;
  const elf = new Image(); elf.src = "assets/elf-wave.svg";

  function sky() {
    const top = g.createLinearGradient(0, -sky0, 0, H); top.addColorStop(0, "#17204f"); top.addColorStop(0.45, "#4b3d8f"); top.addColorStop(0.78, "#d9779b"); top.addColorStop(1, "#ffd2a1");
    g.fillStyle = top; g.fillRect(0, -sky0, W, H + sky0);
    g.fillStyle = "#fff"; for (let i = 0; i < 60; i++) { g.globalAlpha = 0.35 + 0.5 * Math.abs(Math.sin(s.t * 1.5 + i)); g.fillRect(wrap(i * 197.3 - s.x * 0.015, W + 40), (i * 71) % (270 + sky0) - sky0, 3, 3); }
    // northern lights
    STEAM.forEach((c, i) => { g.globalAlpha = 0.2; g.beginPath(); const y0 = 36 + i * 25 - sky0 * 0.35; for (let x = -20; x <= W + 40; x += 40) { const y = y0 + Math.sin(x * 0.0046 + s.t * 0.35 + i * 0.22) * 46 + Math.sin(x * 0.011 - s.t * 0.22) * 16; x < 0 ? g.moveTo(x, y) : g.lineTo(x, y); } g.lineWidth = 27; g.strokeStyle = c; g.stroke(); });
    g.globalAlpha = 1; const mx = W * 0.76; disc(mx, 150 - sky0 * 0.3, 62, "#fff3cf", 0); g.fillStyle = "#f1dcae"; for (const [a, b, r] of [[-20, -14, 13], [18, 16, 17], [22, -24, 7]]) { g.beginPath(); g.arc(mx + a, 150 - sky0 * 0.3 + b, r, 0, 7); g.fill(); }
    // Berlin, far away
    const loop = 1500, off = wrap(s.x * 0.06, loop); g.fillStyle = "#5d4391";
    for (let n = 0; n < 3; n++) { const o = n * loop - off;
      [[0, 90, 90], [90, 70, 140], [170, 110, 80], [290, 60, 170], [360, 130, 100], [640, 80, 120], [730, 120, 70], [860, 70, 160], [940, 140, 95], [1090, 60, 190], [1160, 150, 85], [1330, 80, 130], [1420, 80, 75]].forEach(([x, w, h]) => g.fillRect(o + x, H - 130 - h, w, h + 130));
      g.fillRect(o + 556, H - 420, 8, 300); g.fillRect(o + 558.5, H - 490, 3, 80); g.beginPath(); g.arc(o + 560, H - 385, 23, 0, 7); g.fill(); g.beginPath(); g.moveTo(o + 548, H - 130); g.lineTo(o + 556, H - 400); g.lineTo(o + 564, H - 400); g.lineTo(o + 572, H - 130); g.fill(); }
    // snowy firs
    for (let i = 0; i < Math.ceil(W / 130) + 2; i++) { const n = i + Math.floor(s.x * 0.2 / 130), x = n * 130 - s.x * 0.2, h = 150 + 70 * Math.sin(n * 2.3) ** 2; for (let k = 0; k < 3; k++) { const y = H - 30 - h + k * h * 0.27, w = 34 + k * 20; g.fillStyle = "#3c4f86"; g.beginPath(); g.moveTo(x, y); g.lineTo(x + w, y + h * 0.42); g.lineTo(x - w, y + h * 0.42); g.fill(); g.fillStyle = "#c9cdf0"; g.beginPath(); g.moveTo(x, y); g.lineTo(x + w * 0.42, y + h * 0.176); g.lineTo(x, y + h * 0.13); g.lineTo(x - w * 0.42, y + h * 0.176); g.fill(); } }
    // an elf on a paper plane
    const ex = wrap(700 - s.x * 0.12 + s.t * 26, W + 900) - 200, ey = 205 + Math.sin(s.t * 1.1) * 26; g.save(); g.translate(ex, ey); g.rotate(-0.06 + Math.sin(s.t * 1.1) * 0.05); if (elf.complete && elf.naturalWidth) { const eh = 74; g.drawImage(elf, -34, -eh + 8, eh * elf.naturalWidth / elf.naturalHeight, eh); } shape([[-66, -10], [78, 4], [-40, 24], [-34, 8]], "#fffdf6", 3); shape([[-34, 8], [78, 4], [-40, 24]], "#dfe3f5", 3); g.restore();
    const fog = g.createLinearGradient(0, H - 190, 0, H); fog.addColorStop(0, "#ffe3c400"); fog.addColorStop(1, "#fff1de"); g.fillStyle = fog; g.fillRect(0, H - 190, W, 190);
    g.fillStyle = "#fff"; for (let i = 0; i < 50; i++) { const z = 0.3 + (i % 5) * 0.14; g.globalAlpha = 0.4 + z * 0.5; g.beginPath(); g.arc(wrap(i * 151 - s.x * z * 0.5 + Math.sin(s.t + i) * 12, W), wrap(i * 97 + s.t * 62 * z, H + sky0) - sky0, 1.4 + z * 2.6, 0, 7); g.fill(); } g.globalAlpha = 1;
  }

  function platform(p) {
    // piles of presents, with snow and rails on top
    const from = Math.max(0, Math.floor((s.x - p.x) / 76) - 1), to = Math.min(p.w / 76, from + W / 76 + 4);
    for (let i = from; i < to; i++) for (let k = 0, y = p.y + 16; y < H + 10; y += 70, k++) {
      const x = p.x + i * 76, [c, r] = GIFTS[(i * 3 + p.hue + k * 2 + (i % 4)) % 5]; box(x, y, 76, 70, 4, c, 3); g.fillStyle = r; g.fillRect(x + 32, y + 2, 12, 66); g.fillRect(x + 2, y + 29, 72, 11);
    }
    g.beginPath(); g.moveTo(p.x - 8, p.y + 6); g.lineTo(p.x + p.w + 8, p.y + 6); g.lineTo(p.x + p.w + 8, p.y + 20); for (let x = p.w + 8, i = 0; x > 0; x -= 38, i++) g.quadraticCurveTo(p.x + x - 19, p.y + 30 + (i * 7) % 13, p.x + Math.max(-8, x - 38), p.y + 20); g.closePath(); paint("#fff", 3);
    g.fillStyle = "#8a5f3a"; for (let x = 6; x < p.w - 10; x += 38) g.fillRect(p.x + x, p.y + 3, 22, 7); box(p.x - 4, p.y - 2, p.w + 8, 6, 2, "#8f8b86", 2.5);
    if (p.sign) { const x = p.x + Math.min(p.w * 0.45, 620), y = p.y - 2; font(21); g.textAlign = "center"; const w = g.measureText(p.sign).width + 34; box(x - 4, y - 118, 8, 118, 2, WOOD, 3); box(x - w / 2, y - 150, w, 42, 6, "#fffdf6", 3.5); g.fillStyle = INK; g.fillText(p.sign, x, y - 122); }
  }

  function letter(f) {
    const k = KINDS[f.kind], y = foeY(f), t = s.t * 9 + f.seed;
    g.save(); g.translate(f.x + k.w / 2, y + k.h / 2);
    if (k.fly) for (const d of [-1, 1]) { g.save(); g.scale(d, 1); g.translate(k.w / 2 - 4, -6); g.rotate(Math.sin(t * 1.6) * 0.6); shape([[0, 6], [18, -24], [30, -10], [44, -18], [46, 6], [32, 2], [18, 12]], "#fffdf6"); g.restore(); }
    else { g.lineWidth = 6; g.lineCap = "round"; g.strokeStyle = INK; for (const d of [-1, 1]) { const a = Math.sin(t) * 6 * d; g.beginPath(); g.moveTo(d * k.w * 0.24, k.h / 2 - 2); g.lineTo(d * k.w * 0.24 + a, k.h / 2 + 11); g.lineTo(d * k.w * 0.24 + a - 8, k.h / 2 + 11); g.stroke(); } }
    g.rotate(Math.sin(t * 0.7) * 0.06);
    box(-k.w / 2, -k.h / 2, k.w, k.h, 4, k.fill);
    g.fillStyle = k.mark; font(16); font(Math.min(16, 16 * (k.w - 12) / g.measureText(k.from).width)); g.textAlign = "center"; g.fillText(k.from, 0, -k.h / 2 + 18);
    const e = k.w * 0.19; for (const d of [-1, 1]) { disc(d * e, 4, k.w * 0.105, "#fff", 2.5); disc(d * e - 3, 5, 3.4, INK, 0); g.lineWidth = 4; g.beginPath(); g.moveTo(d * (e + 10), -10); g.lineTo(d * (e - 9), -3); g.stroke(); }
    const m = k.h * 0.32; shape([[-15, m - 5], [15, m - 5], [11, m + 6], [5, m - 1], [0, m + 6], [-5, m - 1], [-11, m + 6]], "#fff", 2.5);
    g.restore();
  }

  const wheel = (x, r) => { const a = s.x / r; disc(x, 46 - r, r, "#4a4440", 3.5); g.lineWidth = 2.5; g.strokeStyle = "#d9d3c8"; g.beginPath(); for (let i = 0; i < 3; i++) { const b = a + i * Math.PI / 3; g.moveTo(x + Math.cos(b) * (r - 4), 46 - r + Math.sin(b) * (r - 4)); g.lineTo(x - Math.cos(b) * (r - 4), 46 - r - Math.sin(b) * (r - 4)); } g.stroke(); disc(x, 46 - r, 3.5, YELLOW, 0); };
  const heightAt = (x) => { const t = s.trail; for (let i = 0; i < t.length; i++) if (t[i].x <= x) { const a = t[i], b = t[i - 1]; return b ? a.y + (b.y - a.y) * (x - a.x) / (b.x - a.x || 1) : a.y; } return t.at(-1)?.y ?? s.y; };
  function wagon(back, load) {
    const x = s.x + PX - back, y = heightAt(x), a = Math.max(-0.5, Math.min(0.5, Math.atan2(heightAt(x + 30) - heightAt(x - 30), 60)));
    g.save(); g.translate(x, y); g.rotate(a); g.fillStyle = INK; g.fillRect(36, 26, 24, 5);
    if (load) { box(-30, -22, 34, 36, 3, GREEN); g.fillStyle = "#ffe0a0"; g.fillRect(-17, -20, 8, 32); box(2, -10, 28, 26, 3, "#2f6fb0"); g.fillStyle = "#fffdf6"; g.fillRect(12, -8, 7, 22); }
    else for (const [dx, dy, r, c] of [[-20, -8, -0.25, "#fffdf6"], [14, -10, 0.2, YELLOW], [-3, -15, -0.05, "#eaf1fb"]]) { g.save(); g.translate(dx, dy); g.rotate(r); box(-19, -13, 38, 27, 2, c, 3); g.lineWidth = 2.5; g.beginPath(); g.moveTo(-18, -12); g.lineTo(0, 3); g.lineTo(18, -12); g.stroke(); g.restore(); }
    box(-40, 4, 80, 24, 4, load ? RED : WOOD); g.fillStyle = load ? YELLOW : "#b98247"; g.fillRect(-37, 13, 74, 5); wheel(-22, 11); wheel(22, 11); g.restore();
  }
  function engine(x, y) {
    const dashing = s.dash > 0; g.save(); g.translate(x, y); g.rotate(dashing ? 0 : Math.max(-0.32, Math.min(0.36, s.vy / 2400))); if (s.ground) g.translate(0, Math.sin(s.t * 34) * 1.1);
    shape([[46, 24], [70, 42], [40, 42]], "#8f8b86"); box(-46, 14, 96, 18, 3, INK, 0); // cowcatcher, frame
    shape([[28, -26], [24, -52], [44, -52], [40, -26]], "#4a4440"); box(20, -60, 28, 10, 3, YELLOW); // chimney
    disc(2, -26, 11, YELLOW); box(-14, -26, 64, 42, 12, RED); g.fillStyle = YELLOW; g.fillRect(6, -24, 5, 38); g.fillRect(28, -24, 5, 38); // boiler
    disc(50, -5, 14, "#4a4440"); disc(55, -5, 6.5, dashing ? "#fff" : "#ffe66d", 2.5); // lamp
    if (dashing) { const l = g.createLinearGradient(60, 0, 250, 0); l.addColorStop(0, "#fff6c8cc"); l.addColorStop(1, "#fff6c800"); g.fillStyle = l; g.beginPath(); g.moveTo(58, -10); g.lineTo(250, -58); g.lineTo(250, 48); g.lineTo(58, 0); g.fill(); }
    box(-50, -44, 40, 62, 4, GREEN); box(-41, -34, 22, 22, 3, "#ffe9b0", 3); disc(-29, -20, 7, "#f2c9a5", 2.5); shape([[-38, -25], [-20, -25], [-32, -39]], RED, 2.5); box(-56, -52, 52, 10, 4, INK, 0); // cab with its driver
    g.beginPath(); g.moveTo(-58, -50); g.quadraticCurveTo(-30, -66, -2, -50); g.closePath(); paint("#fff", 3);
    wheel(-31, 17); wheel(6, 13); wheel(34, 13); const a = s.x / 13; g.lineWidth = 5; g.strokeStyle = YELLOW; g.beginPath(); g.moveTo(-31 + Math.cos(a) * 8, 30 + Math.sin(a) * 7); g.lineTo(34 + Math.cos(a) * 8, 33 + Math.sin(a) * 7); g.stroke();
    g.restore();
  }

  const outlined = (text, x, y, size, fill) => { font(size); g.lineJoin = "round"; g.lineWidth = size * 0.24; g.strokeStyle = INK; g.strokeText(text, x, y); g.fillStyle = fill; g.fillText(text, x, y); };
  function draw() {
    g.setTransform(unit, 0, 0, unit, 0, sky0 * unit); sky();
    const j = calm ? 0 : s.shake; g.save(); g.translate(-s.x + rnd(-j, j), rnd(-j, j));
    for (const p of s.plats) if (p.x < s.x + W + 20 && p.x + p.w > s.x - 20) platform(p);
    for (const c of s.stamps) { if (c.got || c.x > s.x + W + 40) continue; g.save(); g.translate(c.x, c.y); g.rotate(Math.sin(s.t * 3 + c.x) * 0.3); shape(Array.from({ length: 10 }, (_, i) => { const r = i % 2 ? 7 : 16, a = i * Math.PI / 5 - Math.PI / 2; return [Math.cos(a) * r, Math.sin(a) * r]; }), "#ffe66d", 3); g.restore(); }
    // rainbow steam behind the last wagon
    STEAM.forEach((c, i) => { g.beginPath(); let on = false; for (let n = 0; n < s.trail.length; n += 2) { const p = s.trail[n]; if (p.x > s.x + PX - 232) continue; const y = p.y - 6 + i * 7 + Math.sin(n * 0.2 - s.t * 11) * 5; on ? g.lineTo(p.x, y) : g.moveTo(p.x, y); on = true; } g.lineWidth = s.dash > 0 ? 10 : 7.6; g.lineCap = "butt"; g.lineJoin = "round"; g.strokeStyle = c; g.stroke(); });
    for (const f of s.foes) if (!f.dead && f.x < s.x + W + 80 && f.x > s.x - 120) letter(f);
    g.save(); if (s.safe > 0 && Math.floor(s.t * 14) % 2) g.globalAlpha = 0.4; wagon(196, true); wagon(100, false); engine(s.x + PX, s.y); g.restore();
    for (const b of s.bits) { g.save(); g.globalAlpha = Math.min(1, b.life * (b.steam ? 1.3 : 2.5)); g.translate(b.x, b.y); g.rotate(b.a || 0); g.fillStyle = b.c; if (b.paper) g.fillRect(-b.r, -b.r * 0.6, b.r * 2, b.r * 1.2); else { g.beginPath(); g.arc(0, 0, b.r, 0, 7); g.fill(); } g.restore(); }
    g.textAlign = "center"; for (const p of s.pops) { g.globalAlpha = Math.min(1, p.life * 3); g.save(); g.translate(p.x, p.y); g.rotate(-0.07); outlined(p.text, 0, 0, p.choo ? 54 : 42, p.choo ? "#ffe66d" : "#fff"); if (p.sub) outlined(p.sub, 0, 34, 27, "#ffe66d"); g.restore(); } g.globalAlpha = 1;
    g.restore();
    if (mode === "demo") return;
    g.save(); g.translate(0, -sky0); g.textAlign = "left"; outlined(Math.floor(s.score).toLocaleString("en"), 24, 54, 40, "#fff");
    for (let i = 0; i < 3; i++) { g.globalAlpha = i < s.lives ? 1 : 0.28; box(26 + i * 46, 74, 38, 24, 3, "#ffe0a0", 3); disc(45 + i * 46, 86, 5, RED, 0); } g.restore();
    karaoke();
  }
  function karaoke() {
    const at = songTime(); if (at === null) return;
    const l = song.lines.find((x) => at >= x.t - 0.35 && at < x.end - 0.35); if (!l) return;
    const text = l.notes.map((n) => n[1]).join(""); font(100); let size = Math.min(38, 100 * (W - 50) / g.measureText(text).width); font(size); g.textAlign = "left";
    let x = (W - g.measureText(text).width) / 2; const parts = l.notes.map(([t, w]) => { const q = [w, x, at >= t]; x += g.measureText(w).width; return q; });
    g.lineJoin = "round"; g.lineWidth = size * 0.26; g.strokeStyle = INK; for (const [w, px] of parts) g.strokeText(w, px, H - 26); for (const [w, px, sung] of parts) { g.fillStyle = sung ? "#ffe66d" : "#fff"; g.fillText(w, px, H - 26); }
  }

  // ---- Sound: the song is a file (made by song.js), the rest a few oscillators ----
  let ac, loud = false, song, tune, playing, startedAt = 0, songBus;
  function tone(f, to, dur, type = "square", vol = 0.06, at = 0) { const t = ac.currentTime + at, o = ac.createOscillator(), v = ac.createGain(); o.type = type; o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + dur); v.gain.setValueAtTime(vol, t); v.gain.exponentialRampToValueAtTime(0.0008, t + dur); o.connect(v).connect(ac.destination); o.start(t); o.stop(t + dur); }
  let hiss;
  function chooo() { // "ch" is steam, "ooo" a whistle in the key of the song
    const t = ac.currentTime; if (!hiss) { hiss = ac.createBuffer(1, ac.sampleRate / 2, ac.sampleRate); const d = hiss.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
    const n = ac.createBufferSource(), f = ac.createBiquadFilter(), v = ac.createGain(); n.buffer = hiss; f.type = "bandpass"; f.frequency.setValueAtTime(3200, t); f.frequency.exponentialRampToValueAtTime(900, t + 0.4); f.Q.value = 0.8; v.gain.setValueAtTime(0.4, t); v.gain.exponentialRampToValueAtTime(0.05, t + 0.12); v.gain.linearRampToValueAtTime(0, t + 0.45); n.connect(f).connect(v).connect(ac.destination); n.start(t);
    const w = ac.createGain(); w.gain.setValueAtTime(0, t + 0.05); w.gain.linearRampToValueAtTime(0.085, t + 0.1); w.gain.setValueAtTime(0.085, t + 0.36); w.gain.linearRampToValueAtTime(0, t + 0.62); w.connect(ac.destination);
    for (const h of [587.3, 740, 784, 987.8]) { const o = ac.createOscillator(); o.type = "triangle"; o.frequency.setValueAtTime(h * 0.9, t + 0.05); o.frequency.linearRampToValueAtTime(h, t + 0.13); o.frequency.setValueAtTime(h, t + 0.36); o.frequency.linearRampToValueAtTime(h * 0.88, t + 0.62); o.connect(w); o.start(t + 0.05); o.stop(t + 0.64); }
  }
  function blip(k) { if (!loud || !ac || mode === "demo") return; ({ jump: () => tone(320, 700, 0.13, "triangle", 0.09), dash: chooo, smash: () => { tone(200, 40, 0.24, "sawtooth", 0.13); tone(1400, 500, 0.1); }, star: () => tone(1174.7, 1568, 0.09, "triangle", 0.07), ouch: () => tone(420, 60, 0.5, "sawtooth", 0.12) })[k](); }
  const songTime = () => { if (!playing || !loud || mode !== "play") return null; const t = ac.currentTime - startedAt, a = song.loopStart; return t < song.length ? t : a + ((t - a) % (song.length - a)); };
  function stopSong() { playing?.stop(); playing = null; }
  async function startSong() {
    stopSong(); if (!loud) return;
    try { tune ??= Promise.all([fetch("assets/media/song.json").then((r) => r.json()), fetch("assets/media/song.mp3").then((r) => r.arrayBuffer()).then((b) => new Promise((ok, no) => ac.decodeAudioData(b, ok, no)))]); const [plan, buffer] = await tune; song = plan;
      if (playing || !loud || mode === "over" || mode === "demo") return;
      songBus ??= (() => { const v = ac.createGain(); v.gain.value = 0.62; v.connect(ac.destination); return v; })();
      playing = ac.createBufferSource(); playing.buffer = buffer; playing.loop = true; playing.loopStart = song.loopStart; playing.loopEnd = song.length; playing.connect(songBus); startedAt = ac.currentTime; playing.start();
    } catch { tune = undefined; } // no song: the game goes on without
  }
  function setLoud(on) { loud = on; const b = $("#game-sound"); b.textContent = `Sound: ${on ? "on" : "off"}`; b.setAttribute("aria-pressed", on); if (on) { ac ??= new (window.AudioContext || window.webkitAudioContext)(); ac.resume(); } else stopSong(); }

  // ---- Around the game ----
  const panels = ["title", "over", "paused"], show = (id) => { for (const p of panels) $(`#game-${p}`).hidden = p !== id; };
  let best = 0; try { best = Number(localStorage.getItem("dealefeld")) || 0; } catch { /* private window */ }
  function start(sound) {
    if (sound !== undefined) setLoud(sound); reset(); mode = "play"; show(); cv.focus({ preventScroll: true });
    const r = stage.getBoundingClientRect(); if (r.top < 60 || r.bottom > innerHeight) stage.scrollIntoView({ block: "center", behavior: "instant" });
    startSong();
  }
  function end() {
    mode = "over"; stopSong(); const n = Math.floor(s.score), record = n > best, great = n > 12000; if (record) { best = n; try { localStorage.setItem("dealefeld", n); } catch { /* lasts for this visit */ } }
    $("#game-verdict").textContent = great ? "On time!" : "Train cancelled"; $("#game-reason").textContent = great ? "Nobody at the station believed it." : pick(REASONS[s.why]);
    $("#game-score").textContent = n.toLocaleString("en"); $("#game-best").textContent = record ? "Your best ride so far" : `Your best: ${best.toLocaleString("en")}`; $("#game-fact").textContent = s.fact; show("over"); setTimeout(() => mode === "over" && $("#game-again").focus({ preventScroll: true }), 500);
  }
  function pause(on) {
    if (on && mode === "play") { mode = "paused"; s.held = false; ac?.suspend(); show("paused"); }
    else if (!on && mode === "paused") { mode = "play"; ac?.resume(); show(); cv.focus({ preventScroll: true }); }
  }
  $("#game-play").onclick = () => start(true); $("#game-quiet").onclick = () => start(false); $("#game-again").onclick = () => start(); $("#game-resume").onclick = () => pause(false);
  $("#game-sound").onclick = () => { setLoud(!loud); if (loud && mode === "play") startSong(); if (loud && mode === "paused") { ac.suspend(); startSong(); } if (mode === "play") cv.focus({ preventScroll: true }); };
  const JUMP = ["Space", "ArrowUp", "KeyW", "KeyZ", "KeyY"], DASH = ["KeyX", "ArrowRight", "KeyD", "ShiftLeft", "ShiftRight"];
  addEventListener("keydown", (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || mode === "demo" || mode === "over" || $("dialog[open]")) return;
    if (e.code === "Escape" || e.code === "KeyP") return pause(mode === "play");
    if (mode !== "play" || (e.target !== cv && e.target !== document.body) || !(JUMP.includes(e.code) || DASH.includes(e.code))) return;
    e.preventDefault(); if (e.repeat) return; JUMP.includes(e.code) ? jump() : dash();
  });
  addEventListener("keyup", (e) => { if (JUMP.includes(e.code)) s.held = false; });
  cv.addEventListener("pointerdown", (e) => { if (mode !== "play") return; e.preventDefault(); cv.focus({ preventScroll: true }); const r = cv.getBoundingClientRect(); (e.pointerType !== "mouse" ? e.clientX > r.left + r.width / 2 : e.button === 2) ? dash() : jump(); });
  for (const k of ["pointerup", "pointercancel"]) addEventListener(k, () => (s.held = false)); cv.addEventListener("contextmenu", (e) => mode === "play" && e.preventDefault());
  document.addEventListener("visibilitychange", () => document.hidden && pause(true)); addEventListener("blur", () => pause(true));

  function fit() { const r = cv.getBoundingClientRect(), d = Math.min(2, devicePixelRatio || 1); if (!r.width) return; cv.width = r.width * d; cv.height = r.height * d; unit = Math.min(cv.height / H, cv.width / 760); W = cv.width / unit; sky0 = cv.height / unit - H; PX = W < 900 ? 210 : 330; }
  let seen = false, looping = false, last = 0, rest = 0;
  function frame(now) {
    if (!seen) { looping = false; return; }
    requestAnimationFrame(frame); const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (mode === "paused" || (mode === "demo" && calm)) return;
    rest += dt; while (rest >= 1 / 120) { mode === "over" ? decay(1 / 120) : step(1 / 120); rest -= 1 / 120; } draw();
  }
  new IntersectionObserver(([e]) => { seen = e.isIntersecting; if (e.intersectionRatio < 0.3) pause(true); if (seen && !looping) { looping = true; last = performance.now(); requestAnimationFrame(frame); } }, { threshold: [0, 0.3] }).observe(cv);
  fit(); reset(); for (let i = 0; i < 90; i++) step(1 / 120);
  new ResizeObserver(() => { fit(); draw(); }).observe(cv); elf.onload = () => calm && draw();
  window.game = { get s() { return s; }, get mode() { return mode; }, set mode(m) { mode = m; }, get loud() { return loud; }, songTime, reset, step, robot, draw, jump, dash, start, set seen(v) { seen = v; } }; // for checks
})();
