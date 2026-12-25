// ScaryLetters Express: the toy world behind the story. One canvas, no libraries.
//
// Everything is made of small solids in a flat world (x runs down to the right, y down to
// the left, z up) and drawn in isometric projection, back to front. Scrolling moves the
// time `t`: section i rests from i to i + REST, then travels to i + 1. The camera (CAMERA),
// the train (TRAIN) and the letters all follow t.
(() => {
  const stage = document.querySelector("#stage"), canvas = stage?.querySelector("canvas");
  const ctx = canvas?.getContext("2d");
  if (!ctx) return;
  const stops = [...document.querySelectorAll(".stop")];
  const calm = matchMedia("(prefers-reduced-motion: reduce)");
  const REST = 0.6;
  const INK = "#2b2420", PAPER = "#fffdf6", YELLOW = "#f5c51f", RED = "#c8321f", CLAY = "#d97757", GREEN = "#3f7354", WOOD = "#d8a468";

  // ---- Numbers ----
  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const mix = (a, b, p) => a + (b - a) * p;
  const ease = (p) => { p = clamp(p); return p * p * (3 - 2 * p); };
  const span = (v, a, b) => clamp((v - a) / (b - a));
  /** Value of a table [[t, v], …] at t, eased between the rows. */
  function table(rows, at, smooth = ease) {
    if (at <= rows[0][0]) return rows[0][1];
    for (let i = 1; i < rows.length; i++) {
      const [t1, b] = rows[i], [t0, a] = rows[i - 1];
      if (at > t1) continue;
      const p = smooth((at - t0) / (t1 - t0));
      return Array.isArray(a) ? a.map((v, j) => mix(v, b[j], p)) : mix(a, b, p);
    }
    return rows.at(-1)[1];
  }

  // ---- Projection and solids ----
  const COS = Math.cos(Math.PI / 6);
  const flat = ([x, y, z = 0]) => [(x - y) * COS, (x + y) / 2 - z];
  const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  const shades = new Map();
  function shade(color, light) {
    const key = color + light.toFixed(2);
    if (!shades.has(key)) {
      const n = parseInt(color.slice(1), 16);
      shades.set(key, `rgb(${Math.round((n >> 16) * light)} ${Math.round((n >> 8 & 255) * light)} ${Math.round((n & 255) * (light * 0.9 + 0.1))})`);
    }
    return shades.get(key);
  }
  function outline(points) {
    ctx.beginPath();
    for (const p of points) ctx.lineTo(...flat(p));
    ctx.closePath();
  }
  function patch(points, fill, line = INK, width = 1.5) {
    outline(points);
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (line) { ctx.strokeStyle = line; ctx.lineWidth = width; ctx.stroke(); }
  }
  /** A convex solid. `round`: no edges inside, one line around it. */
  function solid(faces, color, { round = false, line = INK, width = 1.5 } = {}) {
    const all = faces.flat(), c = [0, 1, 2].map((i) => all.reduce((s, p) => s + p[i], 0) / all.length);
    for (const f of faces) {
      const [a, b, d] = f, u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
      let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      if (n[0] * (a[0] - c[0]) + n[1] * (a[1] - c[1]) + n[2] * (a[2] - c[2]) < 0) n = n.map((x) => -x);
      const l = Math.hypot(...n);
      if (!l || n[0] + n[1] + n[2] <= 1e-4 * l) continue; // faces away from us
      const fill = shade(color, clamp(0.76 + 0.24 * Math.max(0, n[2] / l) + 0.13 * (n[1] / l), 0.4, 1));
      patch(f, fill, round ? fill : line, round ? 0.8 : width);
    }
    if (round) {
      // The outline of a convex solid is the hull of its corners.
      const pts = all.map(flat).sort((p, q) => p[0] - q[0] || p[1] - q[1]);
      const half = (list) => { const h = []; for (const p of list) { while (h.length > 1 && (h.at(-1)[0] - h.at(-2)[0]) * (p[1] - h.at(-2)[1]) - (h.at(-1)[1] - h.at(-2)[1]) * (p[0] - h.at(-2)[0]) <= 0) h.pop(); h.push(p); } return h.slice(0, -1); };
      ctx.beginPath();
      for (const p of [...half(pts), ...half(pts.reverse())]) ctx.lineTo(...p);
      ctx.closePath(); ctx.strokeStyle = line; ctx.lineWidth = width; ctx.stroke();
    }
  }
  function extrude(base, by, color, how) {
    const top = base.map((p) => add(p, by));
    solid([base, top, ...base.map((p, i) => { const j = (i + 1) % base.length; return [p, base[j], top[j], top[i]]; })], color, how);
  }
  const rect = (x, y, w, d, z = 0) => [[x - w / 2, y - d / 2, z], [x + w / 2, y - d / 2, z], [x + w / 2, y + d / 2, z], [x - w / 2, y + d / 2, z]];
  /** x, y: the middle; z: the bottom; w along x, d along y, h up. */
  const box = (x, y, z, w, d, h, color, how) => extrude(rect(x, y, w, d, z), [0, 0, h], color, how);
  const ring = (x, y, z, r, n = 16) => Array.from({ length: n }, (_, i) => [x + r * Math.cos(i / n * 2 * Math.PI), y + r * Math.sin(i / n * 2 * Math.PI), z]);
  const drum = (x, y, z, r, h, color, n) => extrude(ring(x, y, z, r, n), [0, 0, h], color, { round: true });
  const cone = (x, y, z, r, h, color, n = 14) => { const b = ring(x, y, z, r, n); solid([b, ...b.map((p, i) => [p, b[(i + 1) % n], [x, y, z + h]])], color, { round: true }); };

  // ---- Pictures laid onto surfaces ----
  /** `img` with its top left corner at o, its width along u and its height along v. */
  function decal(img, o, u, v) {
    const w = img.width, h = img.height;
    if (!w) return;
    const [ox, oy] = flat(o), a = flat(u), b = flat(v);
    ctx.save();
    ctx.transform(a[0] / w, a[1] / w, b[0] / h, b[1] / h, ox, oy);
    ctx.drawImage(img, 0, 0);
    ctx.restore();
  }
  /** A picture that always faces us, standing on the point. */
  function stand(img, [x, y, z = 0], h, flip = false) {
    if (!img.width) return;
    const [sx, sy] = flat([x, y, z]), w = h * img.width / img.height;
    ctx.save(); ctx.translate(sx, sy); if (flip) ctx.scale(-1, 1);
    ctx.drawImage(img, -w / 2, -h, w, h);
    ctx.restore();
  }
  function sheet(w, h, draw) {
    const c = document.createElement("canvas"); c.width = w; c.height = h;
    draw(c.getContext("2d"), w, h);
    return c;
  }
  const signs = new Map();
  function sign(text, w, h, { fill = PAPER, ink = INK, size = 0.52, line = null } = {}) {
    const key = [text, w, h, fill].join();
    if (!signs.has(key)) signs.set(key, sheet(w * 5, h * 5, (c, W, H) => {
      c.fillStyle = fill; c.fillRect(0, 0, W, H);
      if (line) { c.strokeStyle = line; c.lineWidth = 9; c.strokeRect(14, 14, W - 28, H - 28); }
      let s = H * size;
      c.font = `700 ${s}px "Helvetica Neue", Arial, sans-serif`;
      s = Math.min(s, s * (W * 0.86) / c.measureText(text).width);
      c.font = `700 ${s}px "Helvetica Neue", Arial, sans-serif`;
      c.fillStyle = ink; c.textAlign = "center"; c.textBaseline = "middle"; c.fillText(text, W / 2, H / 2 + s * 0.04);
    }));
    return signs.get(key);
  }
  const picture = (src) => { const i = new Image(); i.src = src; i.addEventListener("load", () => (dirty = true)); return i; };
  let dirty = true;
  const pics = Object.fromEntries(["read", "open", "wave"].map((k) => [k, picture(`assets/elf-${k}.svg`)]));
  for (const k of ["sock", "sock2", "bauble", "bauble2", "cookie", "ginger", "cane", "star"]) pics[k] = picture(`assets/floor-${k}.svg`);
  pics.monster = picture("assets/logo-express.svg"); pics.code = picture("assets/girocode-express.svg");

  // ---- Letters ----
  const SENDERS = [
    { back: true, paper: "#e9e4d8" },
    { back: true, paper: "#ece7dc" },
    { from: "Beitragsservice", color: "#54524c", paper: "#efeae0" },
    { from: "Kasse Nord", color: "#1d6a5b", paper: "#f7f4ed" },
    { from: "Finanzamt Musterstadt", color: "#33312c", paper: "#f6f3ec", to: "Muster Ventures UG" },
    { from: "Beispiel Wohnen", color: "#2f4b7c", paper: "#f5f2eb" },
    { from: "stadtstrom", color: "#b3261e", paper: "#f8f5ee", stamp: "MAHNUNG" },
    { from: "Förmliche Zustellung", color: INK, paper: YELLOW, court: true },
  ].map((s) => ({ ...s, img: sheet(600, 300, (c, W, H) => {
    c.fillStyle = s.paper; c.fillRect(0, 0, W, H);
    c.lineWidth = 8; c.strokeStyle = INK; c.lineJoin = "round";
    if (s.back) { c.fillStyle = "#fffaf0"; c.beginPath(); c.moveTo(0, 0); c.lineTo(300, 178); c.lineTo(W, 0); c.fill(); c.lineWidth = 5; c.stroke(); c.beginPath(); c.moveTo(0, H); c.lineTo(238, 142); c.moveTo(W, H); c.lineTo(362, 142); c.globalAlpha = 0.35; c.stroke(); c.globalAlpha = 1; c.lineWidth = 8; } else {
      c.fillStyle = s.color; c.font = `700 ${s.court ? 43 : 37}px "Helvetica Neue", Arial, sans-serif`; c.fillText(s.from, 34, 60);
      c.fillStyle = "#fffefa"; c.strokeStyle = "#8d8676"; c.lineWidth = 3; c.beginPath(); c.roundRect(34, 140, 264, 126, 10); c.fill(); c.stroke();
      c.fillStyle = INK; c.font = `24px "Helvetica Neue", Arial, sans-serif`; [s.to ?? "Anna Muster", "Musterweg 1", "12345 Musterstadt"].forEach((l, i) => c.fillText(l, 52, 178 + i * 32));
      if (s.court) { c.font = `23px "Helvetica Neue", Arial, sans-serif`; c.fillText("Amtsgericht Musterstadt", 34, 98); c.fillText("Zugestellt am", 350, 178); c.strokeStyle = INK; c.beginPath(); c.moveTo(350, 236); c.lineTo(560, 236); c.stroke(); c.fillStyle = "#1c3f94"; c.font = `italic 34px "Bradley Hand", cursive`; c.fillText("14.01.27", 356, 226); }
      else { c.strokeStyle = "#6b675f"; c.lineWidth = 4; c.strokeRect(446, 28, 122, 62); c.fillStyle = "#6b675f"; c.font = `600 17px "Helvetica Neue", Arial, sans-serif`; c.fillText("DIALOGPOST", 454, 55); c.fillText("Musterpost", 454, 77); }
      if (s.stamp) { c.save(); c.translate(440, 205); c.rotate(-0.16); c.strokeStyle = c.fillStyle = "#b3261e"; c.lineWidth = 7; c.strokeRect(-112, -34, 224, 66); c.font = `800 42px "Helvetica Neue", Arial, sans-serif`; c.textAlign = "center"; c.fillText(s.stamp, 0, 15); c.restore(); }
    }
    c.lineWidth = 7; c.strokeStyle = INK; c.strokeRect(3, 3, W - 6, H - 6);
  }) }));
  const PAGE = sheet(210, 297, (c, W, H) => {
    c.fillStyle = PAPER; c.fillRect(0, 0, W, H); c.fillStyle = "#1d6a5b"; c.fillRect(22, 24, 84, 16);
    c.fillStyle = "#b9b4a6"; [66, 80, 94, 142, 160, 178, 196, 214, 246].forEach((y, i) => c.fillRect(22, y, i < 3 ? 70 : [166, 150, 160, 120, 90, 60][i - 3], 7));
    c.fillStyle = "#ffd86b"; c.fillRect(18, 174, 128, 15); c.fillStyle = "#8a7c50"; c.fillRect(22, 178, 120, 7);
    c.strokeStyle = INK; c.lineWidth = 7; c.strokeRect(3, 3, W - 6, H - 6);
  });

  /** A flat thing in the air or on the floor. yaw: turn; up: 0 lies, 1 stands; size: its width. */
  function sheetAt(img, [x, y, z], yaw, up, size) {
    const h = size * img.height / img.width, p = up * Math.PI / 2;
    const u = [Math.cos(yaw) * size, Math.sin(yaw) * size, 0];
    const v = [-Math.sin(yaw) * h * Math.cos(p), Math.cos(yaw) * h * Math.cos(p), -h * Math.sin(p)];
    decal(img, [x - u[0] / 2 - v[0] / 2, y - u[1] / 2 - v[1] / 2, z - u[2] / 2 - v[2] / 2], u, v);
  }
  function shadow(x, y, w, d, alpha = 0.2) {
    ctx.beginPath(); const [sx, sy] = flat([x, y, 0]); ctx.ellipse(sx, sy, w, d, 0, 0, 7); ctx.fillStyle = `rgb(20 12 5 / ${alpha})`; ctx.fill();
  }
  /** On an arc from a to b. */
  const hop = (a, b, p, height) => [mix(a[0], b[0], p), mix(a[1], b[1], p), mix(a[2], b[2], p) + Math.sin(p * Math.PI) * height];

  // ---- The railway ----
  const GAUGE = 13;
  /** ["s", length] or ["a", radius, degrees]; a positive turn goes from x towards y. */
  function lay(x, y, heading, parts) {
    const points = [{ x, y, a: heading }];
    for (const [kind, size, turn = 0] of parts) {
      const angle = turn * Math.PI / 180, length = kind === "s" ? size : size * Math.abs(angle), n = Math.ceil(length / 5);
      for (let i = 0; i < n; i++) {
        heading += angle / n / 2; x += Math.cos(heading) * length / n; y += Math.sin(heading) * length / n; heading += angle / n / 2;
        points.push({ x, y, a: heading, s: points.at(-1).s });
      }
    }
    let s = 0;
    points.forEach((p, i) => { if (i) s += Math.hypot(p.x - points[i - 1].x, p.y - points[i - 1].y); p.s = s; });
    return points;
  }
  const S = Math.PI / 2, OUT = [["a", 190, -60], ["a", 190, 60], ["s", 260], ["a", 190, 60], ["a", 190, -60]];
  const LINE = lay(690, 240, S, [["s", 660], ["a", 90, -90], ["s", 520], ["a", 90, 90], ["s", 150], ...OUT, ["a", 90, -90], ["s", 480]]);
  const SIDINGS = [lay(1390, 1230, S, [["s", 918.2]]), lay(1390, 1230, S, OUT.map(([k, r, t]) => (t ? [k, r, -t] : [k, r])))];
  function on(s) {
    const i = clamp(LINE.findIndex((p) => p.s >= s), 1, LINE.length - 1), b = LINE[i], a = LINE[i - 1], p = clamp((s - a.s) / (b.s - a.s));
    return { x: mix(a.x, b.x, p), y: mix(a.y, b.y, p), a: mix(a.a, b.a, p) };
  }
  const side = (p, d, z) => [p.x - Math.sin(p.a) * d, p.y + Math.cos(p.a) * d, z];
  function track(points) {
    const strip = (from, to, z) => [...points.map((p) => side(p, from, z)), ...points.toReversed().map((p) => side(p, to, z))];
    patch(strip(-GAUGE, GAUGE, 0), shade(WOOD, 0.62), INK, 3);
    patch(strip(-GAUGE, GAUGE, 4), WOOD, INK, 1);
    for (const d of [-7, 7]) patch(strip(d - 1.7, d + 1.7, 4), shade(WOOD, 0.66), null);
    ctx.beginPath();
    for (let i = 24; i < points.length; i += 24) { ctx.moveTo(...flat(side(points[i], -GAUGE, 4))); ctx.lineTo(...flat(side(points[i], GAUGE, 4))); }
    ctx.strokeStyle = shade(WOOD, 0.6); ctx.lineWidth = 1.4; ctx.stroke();
  }

  // ---- The train. Built around 0,0 looking along `a`; l: ahead, d: to the right of it, z: up ----
  function car({ x, y, a }, build) {
    const c = Math.cos(a), s = Math.sin(a);
    const w = (l, d, z) => [x + c * l - s * d, y + s * l + c * d, z + 4];
    const near = c - s > 0 ? 1 : -1; // the long side that faces us
    const block = (l, d, z, len, wide, h, color, how) => extrude([w(l - len / 2, d - wide / 2, z), w(l + len / 2, d - wide / 2, z), w(l + len / 2, d + wide / 2, z), w(l - len / 2, d + wide / 2, z)], [0, 0, h], color, how);
    const wheel = (l, d, r) => {
      const rim = Array.from({ length: 14 }, (_, i) => w(l + r * Math.cos(i / 7 * Math.PI), d * near, r + r * Math.sin(i / 7 * Math.PI)));
      const out = [-s * 3 * near, c * 3 * near, 0];
      extrude(rim, out, "#4a4340", { round: true });
      patch(Array.from({ length: 10 }, (_, i) => add(w(l + r * 0.5 * Math.cos(i / 5 * Math.PI), d * near, r + r * 0.5 * Math.sin(i / 5 * Math.PI)), out)), YELLOW, INK, 1);
    };
    build({ w, block, wheel, front: c + s > 0 ? 1 : -1, near });
  }
  const loco = (p) => car(p, ({ w, block, wheel }) => {
    for (const l of [-15, 1, 17]) wheel(l, -11, l < 0 ? 9 : 7);
    block(2, 0, 7, 58, 20, 6, "#4a4340");
    const tube = (l, len, r, color) => { const a = w(l, 0, 25), b = w(l + len, 0, 25); extrude(Array.from({ length: 16 }, (_, i) => w(l, r * Math.cos(i / 8 * Math.PI), 25 + r * Math.sin(i / 8 * Math.PI))), [b[0] - a[0], b[1] - a[1], 0], color, { round: true }); };
    tube(-8, 34, 11, RED); tube(8, 4, 11.6, YELLOW); tube(26, 4, 9, "#4a4340");
    block(-17, 0, 13, 20, 24, 27, GREEN);
    const c = w(17, 0, 35); drum(c[0], c[1], c[2], 4, 12, "#4a4340", 12); drum(c[0], c[1], c[2] + 12, 6, 5, RED, 12);
    const d = w(3, 0, 35); drum(d[0], d[1], d[2], 4.5, 5, YELLOW, 12);
    stand(pics.monster, w(-17, 0, 36), 34);
    for (const l of [-15, 1, 17]) wheel(l, 11, l < 0 ? 9 : 7);
  });
  const wagon = (p, color, load) => car(p, (tools) => {
    const { w, block, wheel } = tools;
    for (const l of [-14, 14]) wheel(l, -11, 7);
    block(0, 0, 8, 48, 26, 5, color);
    const s = w(33, 0, 10), e = w(24, 0, 10);
    ctx.beginPath(); ctx.moveTo(...flat(s)); ctx.lineTo(...flat(e)); ctx.strokeStyle = INK; ctx.lineWidth = 3; ctx.stroke();
    load?.(tools);
    for (const l of [-14, 14]) wheel(l, 11, 7);
  });
  /** An open wagon with sheets of paper in it. */
  const papers = (n) => ({ w, block }) => {
    for (let i = 0; i < n; i++) block((i % 3 - 1) * 1.5, (i % 2) * 2 - 1, 13 + i * 2, 32, 20, 2, PAPER, { width: 0.9 });
    block(-22, 0, 13, 3, 26, 9, GREEN); block(22, 0, 13, 3, 26, 9, GREEN);
  };

  // ---- The open present box; letters stand in it ----
  function present(x, y, z, yaw, k, inside, color = RED, ribbon = YELLOW) {
    const W = 88 * k, D = 64 * k, H = 92 * k, c = Math.cos(yaw), s = Math.sin(yaw);
    const at = (l, d, h) => [x + c * l - s * d, y + s * l + c * d, z + h];
    const corners = [[-W, -D], [W, -D], [W, D], [-W, D]];
    const walls = corners.map((a, i) => { const b = corners[(i + 1) % 4], n = [a[1] === b[1] ? 0 : Math.sign(a[0]), a[1] === b[1] ? Math.sign(a[1]) : 0]; return { a, b, n: [c * n[0] - s * n[1], s * n[0] + c * n[1]] }; });
    const wall = ({ a, b, n }, near) => {
      const fill = shade(color, near ? 0.72 + 0.16 * n[1] : 0.52 - 0.07 * n[1]);
      patch([at(...a, 0), at(...b, 0), at(...b, H), at(...a, H)], fill, INK, 2 * Math.sqrt(k));
      if (!near) return;
      const m = (p) => [mix(a[0], b[0], p), mix(a[1], b[1], p)];
      patch([at(...m(0.42), 0), at(...m(0.58), 0), at(...m(0.58), H), at(...m(0.42), H)], shade(ribbon, 0.8 + 0.16 * n[1]), INK, 1.4 * Math.sqrt(k));
      const o = 1.05, lip = (p, h) => at(p[0] * o, p[1] * o, h);
      patch([lip(a, H - 15 * k), lip(b, H - 15 * k), lip(b, H), lip(a, H)], shade(color, 0.86 + 0.16 * n[1]), INK, 1.6 * Math.sqrt(k));
    };
    const far = (q) => q.n[0] + q.n[1] < 0;
    patch(corners.map((q) => at(...q, 0)), shade(color, 0.36), INK, 1);
    walls.filter(far).forEach((q) => wall(q, false));
    inside?.(at);
    walls.filter((q) => !far(q)).sort((p, q) => p.n[0] + p.n[1] - q.n[0] - q.n[1]).forEach((q) => wall(q, true));
  }

  // The living room lies a bit up from the railway.
  const ROOM = -200, room = (x, y) => [x + ROOM, y + ROOM];
  // The pile as it lies under the tree: place, turn. Same order as SENDERS, bottom first.
  const LIE = [[95, 205, -1.06], [235, 75, -0.5], [150, 238, -0.72], [70, 108, -0.55], [170, 40, -0.96], [48, 190, -0.92], [215, 165, -0.93], [128, 125, -0.71]].map(([x, y, a]) => [...room(x, y), a]);
  const BOX = [...room(470, 190), 0], BELT = [418, 412, 30];
  const small = 0.34;

  function boxNow(t) {
    if (t < 1.62) return { at: BOX, yaw: 0, k: 1 };
    if (t < 2) { const p = ease(span(t, 1.62, 1.99)); return { at: hop(BOX, BELT, p, 130), yaw: 0, k: mix(1, small, p) }; }
    const w = on(train(t) - 128), seat = [w.x, w.y, 17], p = ease(span(t, 2.62, 2.84));
    return { at: p < 1 ? hop(BELT, seat, p, 120) : seat, yaw: p * w.a, k: small };
  }
  const flying = (i, t) => ease(span(t, 0.36 + i * 0.045, 0.8 + i * 0.045));
  /** Where letter i is inside the box: rows from back to front. */
  const slot = (i) => ({ l: [-52, 38, -14, -46, 30, -20, 48, 4][i], d: -46 + i * 12, z: 90 + [16, 24, 8, 26, 14, 22, 10, 18][i], lean: [-0.1, 0.12, 0.05, -0.14, 0.08, 0.13, -0.09, 0.05][i] });
  function letterInBox(i, at, yaw, k) {
    // On the train the letters turn against the box, so they never show us their thin edge.
    const q = slot(i), u = [Math.cos(-yaw), Math.sin(-yaw)], size = 128 * k;
    const o = at(q.l * 0.62 * k, q.d * k, q.z * k), e = q.lean;
    const across = [u[0] * size * Math.cos(e), u[1] * size * Math.cos(e), Math.sin(e) * size], down = [u[0] * size * 0.5 * Math.sin(e), u[1] * size * 0.5 * Math.sin(e), -size * 0.5 * Math.cos(e)];
    decal(SENDERS[i].img, [o[0] - across[0] / 2 - down[0] / 2, o[1] - across[1] / 2 - down[1] / 2, o[2] - across[2] / 2 - down[2] / 2], across, down);
  }

  // ---- Timetable ----
  const TRAIN = [[2.84, 234], [4, 1143], [4.62, 1143], [5.6, 2320], [6, 3150]];
  const train = (t) => table(TRAIN, t);
  const CAMERA = [ // t, [x, y, z, height of the view]
    [0, [-70, -70, 212, 820]], [0.3, [-70, -70, 212, 820]], [0.95, [140, -20, 75, 560]], [1.6, [235, 5, 60, 440]],
    [2, [548, 392, 50, 410]], [2.75, [560, 392, 50, 410]], [3.1, [700, 590, 60, 440]], [3.35, [705, 830, 50, 440]], [3.6, [840, 955, 50, 430]], [4, [1062, 935, 84, 395]], [4.62, [1062, 935, 84, 395]],
    [5, [1490, 1430, 20, 640]], [5.3, [1540, 1580, 20, 620]], [5.62, [1510, 1780, 20, 600]], [6, [1786, 2160, 55, 458]], [7, [1786, 2160, 55, 458]],
  ];

  // ---- Things that stand around ----
  function tree(x, y, now) {
    drum(x, y, 0, 34, 34, RED, 18); drum(x, y, 34, 13, 26, "#7d5233", 12);
    const tiers = [[52, 142, 150, "#3a6b4e"], [128, 116, 138, "#437a59"], [200, 90, 126, "#4c8965"], [268, 64, 112, "#559871"]];
    tiers.forEach(([z, r, h, color], n) => {
      const N = 22, rim = Array.from({ length: N }, (_, i) => { const a = (i + n * 0.5) / N * 2 * Math.PI, q = i % 2 ? r * 0.84 : r; return [x + q * Math.cos(a), y + q * Math.sin(a), z + (i % 2 ? 9 : 0)]; });
      const faces = rim.map((p, i) => { const q = rim[(i + 1) % N]; return { p, q, d: p[0] + q[0] + p[1] + q[1], n: [(p[0] + q[0]) / 2 - x, (p[1] + q[1]) / 2 - y], i }; }).sort((a, b) => a.d - b.d);
      for (const f of faces) patch([f.p, f.q, [x, y, z + h]], shade(color, clamp(0.86 + 0.14 * f.n[1] / r - 0.08 * f.n[0] / r + (f.i % 2 ? 0.07 : -0.05), 0.5, 1)), "#234432", 1.2);
      // A garland and what hangs on it. Only the side that faces us.
      const on = (deg, up, out = 1.02) => { const a = (45 + deg) * Math.PI / 180, q = r * (1 - up) * out; return [x + q * Math.cos(a), y + q * Math.sin(a), z + h * up]; };
      ctx.beginPath(); for (let d = -88; d <= 88; d += 8) ctx.lineTo(...flat(on(d, 0.24 + 0.05 * Math.cos(d / 14)))); ctx.strokeStyle = YELLOW; ctx.lineWidth = 2.4; ctx.stroke();
      for (let j = 0; j < 7 - n; j++) {
        const [sx, sy] = flat(on(-78 + 156 * j / (6 - n), 0.23)), color = [YELLOW, "#ff8d6b", PAPER][(j + n) % 3], lit = 0.55 + 0.45 * Math.sin(now * 2.4 + j * 2 + n);
        const g = ctx.createRadialGradient(sx, sy, 1, sx, sy, 17); g.addColorStop(0, `rgb(255 214 110 / ${0.75 * lit})`); g.addColorStop(1, "rgb(255 214 110 / 0)");
        ctx.fillStyle = g; ctx.fillRect(sx - 17, sy - 17, 34, 34);
        ctx.beginPath(); ctx.arc(sx, sy, 4.4, 0, 7); ctx.fillStyle = color; ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 1.4; ctx.stroke();
      }
      for (let j = 0; j < 3 - (n > 1); j++) {
        const deg = (n > 1 ? [-34, 40] : [-58, 2, 56])[j] + n * 7, [sx, sy] = flat(on(deg, 0.42, 1.06));
        if ((j + n) % 2) { ctx.beginPath(); ctx.arc(sx, sy, 9, 0, 7); ctx.fillStyle = [RED, "#2f6fb2", CLAY][(j + n) % 3]; ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 1.6; ctx.stroke(); ctx.beginPath(); ctx.arc(sx - 3, sy - 3, 2.2, 0, 7); ctx.fillStyle = "#ffffffb0"; ctx.fill(); }
        else { ctx.save(); ctx.translate(sx, sy); ctx.rotate(deg / 300); ctx.fillStyle = PAPER; ctx.strokeStyle = INK; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.roundRect(-17, -11, 34, 22, 2); ctx.fill(); ctx.stroke(); ctx.beginPath(); ctx.moveTo(-16, -10); ctx.lineTo(0, 3); ctx.lineTo(16, -10); ctx.stroke(); ctx.beginPath(); ctx.arc(0, 2, 2.6, 0, 7); ctx.fillStyle = RED; ctx.fill(); ctx.restore(); }
      }
    });
    stand(pics.monster, [x, y, 362], 66);
  }
  function lid(x, y, w, d, color, ribbon) {
    box(x, y, 0, w, d, 11, color);
    patch(rect(x, y, w * 0.18, d, 11), ribbon, INK, 1.2); patch(rect(x, y, w, d * 0.18, 11), ribbon, INK, 1.2);
    const [sx, sy] = flat([x, y, 14]);
    for (const m of [-1, 1]) { ctx.beginPath(); ctx.ellipse(sx + m * 11, sy - 4, 11, 6, m * -0.5, 0, 7); ctx.fillStyle = ribbon; ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 1.5; ctx.stroke(); }
  }
  function fir(x, y, k = 1) { shadow(x, y, 24 * k, 12 * k, 0.16); drum(x, y, 0, 4 * k, 10 * k, "#7d5233", 8); cone(x, y, 9 * k, 22 * k, 34 * k, "#3f7354"); cone(x, y, 26 * k, 17 * k, 30 * k, "#4c8965"); cone(x, y, 42 * k, 12 * k, 26 * k, "#559871"); }
  function lamp(x, y) { drum(x, y, 0, 5, 4, "#4a4340", 10); drum(x, y, 4, 1.8, 52, "#4a4340", 8); const [sx, sy] = flat([x, y, 62]); const g = ctx.createRadialGradient(sx, sy, 2, sx, sy, 42); g.addColorStop(0, "rgb(255 220 130 / .55)"); g.addColorStop(1, "rgb(255 220 130 / 0)"); ctx.fillStyle = g; ctx.fillRect(sx - 42, sy - 42, 84, 84); ctx.beginPath(); ctx.arc(sx, sy, 7, 0, 7); ctx.fillStyle = "#ffe9ad"; ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 1.5; ctx.stroke(); }
  /** A slab like cotton snow under a station. */
  const slab = (x, y, w, d, color = "#f2eee4") => box(x, y, 0, w, d, 5, color, { width: 1.8 });
  /** A German station sign on two posts, looking to the left. */
  function station(name, x, y, w = 128, z = 58) {
    for (const m of [-1, 1]) box(x + m * w * 0.36, y, 0, 5, 5, z, "#4a4340");
    box(x, y, z, w, 5, 27, "#1f4e96");
    decal(sign(name, w, 27, { fill: "#1f4e96", ink: "#ffffff", line: "#ffffff" }), [x - w / 2, y + 2.5, z + 27], [w, 0, 0], [0, 0, -27]);
  }
  function house(x, y, w, d, h, color) {
    box(x, y, 5, w, d, h, color);
    const e = 9, z = 5 + h, g = h * 0.62; // gable along x
    const a = [[x - w / 2 - e, y - d / 2 - e, z], [x - w / 2 - e, y + d / 2 + e, z], [x - w / 2 - e, y, z + g]];
    extrude(a, [w + 2 * e, 0, 0], "#f7f4ec", { width: 1.8 });
    for (const dx of [-0.3, 0.3]) { const p = [x + dx * w - 11, y + d / 2, 5 + h * 0.78]; patch([p, add(p, [22, 0, 0]), add(p, [22, 0, -24]), add(p, [0, 0, -24])], "#ffdf8a", INK, 2); }
    const q = [x - 12, y + d / 2, 5 + h * 0.66]; patch([q, add(q, [24, 0, 0]), add(q, [24, 0, -h * 0.66]), add(q, [0, 0, -h * 0.66])], "#7d5233", INK, 2);
  }
  /** A big folder that stands open beside the track. */
  function folder(x, y, name) {
    const w = 118;
    const slabX = (x0, h, color) => box(x0, y, 0, 5, w, h, color, { width: 1.8 });
    box(x - 14, y - w * 0.27, 96, 5, w * 0.4, 13, "#ee8d6a", { width: 1.8 }); slabX(x - 14, 98, "#ee8d6a");
    for (let i = 0; i < 4; i++) box(x - 9 + i * 4, y + (i % 2 ? 4 : -4), 6, 2, w - 18, 84 - i * 4, PAPER, { width: 1 });
    slabX(x + 9, 72, "#ffa685");
    decal(sign(name, 96, 26, { fill: PAPER }), [x + 11.5, y + 48, 52], [0, -96, 0], [0, 0, -26]);
  }
  function signpost(name, x, y) {
    box(x, y, 0, 5, 5, 58, "#7d5233");
    box(x, y, 46, 5, 96, 26, YELLOW, { width: 1.8 });
    decal(sign(name, 96, 26, { fill: YELLOW }), [x + 2.5, y + 48, 72], [0, -96, 0], [0, 0, -26]);
  }
  /** What the elf finds out: a label floating above. */
  function finding(text, [x, y, z], p) {
    if (p <= 0) return;
    const [sx, sy] = flat([x, y, z]);
    ctx.save(); ctx.translate(sx, sy); ctx.scale(ease(p), ease(p));
    ctx.font = `650 13px system-ui, "Segoe UI", sans-serif`; const w = ctx.measureText(text).width + 18;
    ctx.beginPath(); ctx.roundRect(-w / 2, -11.5, w, 23, 8); ctx.fillStyle = "#ffe0a0"; ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 1.8; ctx.stroke();
    ctx.fillStyle = INK; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText(text, 0, 1); ctx.restore();
  }
  function phone(x, y, z, now) {
    const w = 92, h = 158;
    box(x, y, z, w, 9, h, "#1b1a19", { width: 2.2 });
    const o = (dx, dz) => [x - w / 2 + dx, y + 4.5, z + h - dz];
    patch([o(6, 7), o(w - 6, 7), o(w - 6, h - 7), o(6, h - 7)], "#7a5a3f", INK, 1);
    decal(PAGE, o(21, 22), [50, 0, 0], [0, 0, -71]);
    const line = (pts) => { ctx.beginPath(); pts.forEach((p) => ctx.lineTo(...flat(p))); ctx.stroke(); };
    ctx.strokeStyle = "#ffd98a"; ctx.lineWidth = 2.6;
    for (const [cx, cz, dx, dz] of [[14, 15, 1, 1], [w - 14, 15, -1, 1], [14, 101, 1, -1], [w - 14, 101, -1, -1]]) line([o(cx + dx * 12, cz), o(cx, cz), o(cx, cz + dz * 12)]);
    const s = 20 + (calm.matches ? 40 : (Math.sin(now * 2.2) + 1) * 37); ctx.strokeStyle = "#8fe0b0"; line([o(14, s), o(w - 14, s)]);
    const c = Array.from({ length: 16 }, (_, i) => o(w / 2 + 10 * Math.cos(i / 8 * Math.PI), 128 + 10 * Math.sin(i / 8 * Math.PI))); patch(c, "#ffffff", INK, 1.5);
  }

  /** Planks, 70 wide and 420 long. The page has the same ones (floorTile in drawings.mjs). */
  function floor(cx, cy, reach, k) {
    const css = getComputedStyle(document.documentElement), tones = [null, new Path2D(), new Path2D()], seams = new Path2D(), m = (a, b) => ((a % b) + b) % b;
    const line = (path, ...pts) => pts.forEach((p, i) => path[i ? "lineTo" : "moveTo"](...flat(p)));
    for (let r = Math.floor((cy - reach) / 70); r * 70 < cy + reach; r++) {
      const row = m(r, 12), off = (row * 137) % 420, y = r * 70;
      for (let n = Math.floor((cx - reach - off) / 420); n * 420 + off < cx + reach; n++) {
        const x = n * 420 + off, [sx, sy] = flat([x + 210, y + 35]), [fx, fy] = flat([cx, cy]);
        if (Math.abs(sx - fx) > reach + 220 || Math.abs(sy - fy) > reach + 130) continue;
        const tone = tones[(row * 7 + m(n, 2) * 5) % 3];
        if (tone) line(tone, [x, y], [x + 420, y], [x + 420, y + 70], [x, y + 70]);
        line(seams, [x + 420, y], [x, y], [x, y + 70]);
      }
    }
    ctx.strokeStyle = css.getPropertyValue("--seam"); ctx.lineWidth = 1.3 / k; ctx.stroke(seams);
    ctx.fillStyle = css.getPropertyValue("--plank"); ctx.fill(tones[2]); ctx.globalAlpha = 0.5; ctx.fill(tones[1]); ctx.globalAlpha = 1;
  }
  /** What was left lying around: [picture, x, y, turn, size] */
  const FLOOR = [
    ["sock2", -125, -540, 0.3, 96], ["cookie", -370, -753, 1.6, 66], ["star", -660, -390, 0.8, 62], ["bauble", -240, -640, 0, 44],
    ["sock", 262, -398, 0.5, 84], ["cookie", 60, -470, 1, 52], ["bauble", 330, -250, 0, 36], ["ginger", 160, 262, 2.6, 78], ["star", 300, 120, 0.4, 48],
    ["sock2", 420, 130, -0.8, 66], ["cookie", 700, 480, 2, 38], ["bauble2", 430, 520, 0, 26], ["cane", 480, 590, 0.6, 48],
    ["cookie", 830, 760, 0, 40], ["star", 960, 1010, 1, 38], ["sock", 1190, 1000, 2.2, 56], ["bauble", 900, 940, 0, 24],
    ["ginger", 1300, 1440, 0.4, 70], ["sock2", 1660, 1330, 1.4, 70], ["bauble2", 1420, 1880, 0, 32], ["cane", 1740, 1720, 2, 60],
    ["cookie", 1600, 2290, 1.2, 44], ["sock", 1800, 2360, -0.6, 62], ["star", 2020, 2060, 2, 42], ["bauble", 2080, 2180, 0, 28],
  ];

  // ---- The picture at time t ----
  let W = 0, H = 0, dpr = 1, wide = true;
  function draw(t, now) {
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, canvas.width, canvas.height);
    const [cx, cy, cz, view] = table(CAMERA, t), [fx, fy] = flat([cx, cy, cz]);
    const space = wide ? W * 0.6 : W, k = Math.min(H / view, space / (view * (wide ? 1.02 : 0.98)));
    const midX = wide ? W * 0.7 : W / 2, midY = H * (wide ? 0.52 : 0.5);
    ctx.setTransform(k * dpr, 0, 0, k * dpr, (midX - fx * k) * dpr, (midY - fy * k) * dpr);
    ctx.lineJoin = ctx.lineCap = "round"; ctx.imageSmoothingQuality = "high";
    const seen = (x, y, r) => { const [sx, sy] = flat([x, y, 0]), px = midX + (sx - fx) * k, py = midY + (sy - fy) * k, q = r * k; return px > -q && px < W + q && py > -q && py < H + q; };

    FLOOR.forEach(([k, x, y, yaw, size]) => { if (!seen(x, y, 90)) return; if (k.startsWith("bauble")) { shadow(x, y, size * 0.42, size * 0.2); stand(pics[k], [x, y, -2], size); } else sheetAt(pics[k], [x, y, 1], yaw, 0, size); });
    const rug = room(105, 105);
    if (seen(...rug, 420)) { patch(ring(...rug, 0, 285, 56), "#a8382a", INK, 2.4); patch(ring(...rug, 0, 268, 56), null, "#f0d9a8", 5); patch(ring(...rug, 0, 242, 56), null, "#f0d9a8", 2); }

    // Stations stand on slabs, the track lies between them
    slab(545, 385, 262, 190); slab(1060, 905, 300, 116); slab(1735, 2140, 420, 130); slab(690, 190, 60, 60);
    SIDINGS.forEach(track); track(LINE);

    const things = [], put = (x, y, fn, r = 160) => { if (seen(x, y, r)) things.push({ d: x + y, fn }); };
    const s = train(t), at = boxNow(t);

    put(ROOM, ROOM, () => { shadow(ROOM, ROOM, 150, 78, 0.28); tree(ROOM, ROOM, now); }, 520);
    const gift = (x, y, k, colors) => put(...room(x, y), () => present(...room(x, y), 0, 0, k, null, ...colors));
    const top = (x, y, w, d, ...colors) => put(...room(x, y), () => lid(...room(x, y), w, d, ...colors));
    gift(-140, 105, 0.5, ["#2f6fb2", PAPER]); top(-70, 225, 80, 60, "#2f6fb2", PAPER);
    gift(150, -130, 0.56, ["#7a4a86", YELLOW]); top(272, -50, 88, 66, "#7a4a86", YELLOW);
    // The pile, and the letters on their way into the box
    SENDERS.forEach((l, i) => {
      const [x, y, yaw] = LIE[i], p = flying(i, t);
      if (p >= 1) return;
      const q = slot(i), goal = [BOX[0] + q.l * 0.62, BOX[1] + q.d, q.z], size = mix(l.court ? 172 : 156, 128, p);
      const place = hop([x, y, 2 + i * 1.6], goal, p, 190);
      if (seen(x, y, 460)) things.push({ d: p ? 600 + i : -110 + i * 0.01, fn: () => { if (p && p < 0.55) shadow(place[0], place[1], 50, 22, 0.14); sheetAt(l.img, place, yaw * (1 - p) + Math.sin(p * Math.PI) * 0.5, ease(p), size); } });
    });
    const inBox = (i) => flying(i, t) >= 1 && !(t > 2.02 && t < 2.62 && i < 7 && i % 2 === 0 && span(t, 2, 2.6) * 8 > i);
    put(at.at[0], at.at[1] + (t > 2.8 ? 2 : at.at[2] > 40 ? 60 : 0), () => { if (at.k === 1) shadow(at.at[0], at.at[1], 132 * (1 - span(t, 1.62, 1.75)), 68, 0.22); present(...at.at, at.yaw, at.k, (w) => { const depth = (i) => { const q = slot(i), o = w(q.l * 0.62, q.d, 0); return o[0] + o[1]; }; SENDERS.map((_, i) => i).filter(inBox).sort((a, b) => depth(a) - depth(b)).forEach((i) => letterInBox(i, w, at.yaw, at.k)); }); }, 260);
    top(640, 175, 176, 128, RED, YELLOW);

    // Bad Scannen: the start of the line
    put(430, 318, () => station("Bad Scannen", 422, 302, 112, 74));
    put(560, 335, () => phone(568, 338, 5, now));
    put(485, 352, () => stand(pics.open, [492, 356, 5], 88));
    put(630, 350, () => stand(pics.wave, [648, 336, 5], 84, true));
    put(545, 400, () => { for (const x of [440, 545, 640]) box(x, 412, 5, 10, 34, 18, "#7d5233"); box(545, 412, 22, 232, 44, 8, "#4a4340"); patch(rect(545, 412, 226, 34, 30.5), "#6b625c", INK, 1);
      ctx.strokeStyle = "#4a4340"; ctx.lineWidth = 1.4; ctx.beginPath(); for (let j = 0; j < 14; j++) { const x = 433 + ((j * 16 + (calm.matches ? 0 : now * 26)) % 224); ctx.moveTo(...flat([x, 395.5, 30.5])); ctx.lineTo(...flat([x, 428.5, 30.5])); } ctx.stroke(); }, 260);
    // The beam and what runs through it
    const scanning = span(t, 1.96, 2.04) * (1 - span(t, 2.56, 2.62));
    if (scanning) put(565, 415, () => {
      patch([[568, 343, 150], [600, 396, 31], [600, 430, 31], [536, 430, 31], [536, 396, 31]], `rgb(255 217 138 / ${0.38 * scanning})`, null);
      for (let j = 0; j < 4; j++) {
        const u = ((calm.matches ? 0.12 : now * 0.12) + j / 4) % 1, x = mix(452, 652, u), drop = span(u, 0.93, 1);
        ctx.globalAlpha = scanning * span(u, 0, 0.06);
        if (x < 568) sheetAt(SENDERS[[3, 6, 5, 4][j]].img, [x, 412, 32], 0, 0, 46);
        else sheetAt(PAGE, hop([x, 412, 32], [690, 410, 34], drop, 14), -S, 0, 24);
        ctx.globalAlpha = 1;
      }
    }, 260);

    // ScaryLetters Express: the gate over the line
    put(690, 700, () => { box(650, 700, 0, 9, 9, 108, "#7d5233"); });
    put(740, 712, () => { box(730, 700, 0, 9, 9, 108, "#7d5233"); box(690, 700, 100, 168, 8, 34, RED, { width: 2 }); decal(sign("ScaryLetters Express", 168, 34, { fill: RED, ink: PAPER, line: YELLOW, size: 0.5 }), [606, 704, 134], [168, 0, 0], [0, 0, -34]); stand(pics.monster, [690, 700, 132], 44); });
    for (const [x, y, q] of [[590, 610, 1.2], [560, 720, 0.9], [800, 560, 1], [830, 640, 1.3], [600, 860, 1.1], [860, 850, 1], [650, 1010, 1.2], [905, 1100, 1.3], [1180, 1080, 1], [1290, 900, 1.2], [1500, 1130, 1.2], [1270, 1290, 1], [1090, 1330, 1.2], [1700, 1500, 1.3], [1690, 1900, 1.1], [1230, 2120, 1.2], [1330, 2250, 1], [1560, 2340, 1.2], [1860, 2330, 1]]) put(x, y, () => fir(x, y, q), 60);
    put(780, 780, () => lamp(780, 780), 80); put(620, 520, () => lamp(620, 520), 80);

    // Prüfhausen: the elf with the reading glasses
    put(985, 868, () => house(962, 872, 92, 46, 58, "#e2b04a"));
    put(1140, 868, () => station("Prüfhausen", 1132, 864, 122, 62));
    const asked = span(t, 4, 4.1) * (1 - span(t, 4.6, 4.68));
    put(1062, 905, () => { stand(pics.read, [1066, 906, 5], 118); });
    put(1080, 1100, () => ["From: Kasse Nord", "Wants: 484.80 €", "Object by 12 Feb"].forEach((x, i) => finding(x, [1066, 905, 146 + i * 26], calm.matches ? asked : span(t, 4.08 + i * 0.11, 4.2 + i * 0.11) * (1 - span(t, 4.62, 4.7)))));
    if (asked) { const w = on(s - 62), p = ease(span(t, 4, 4.1)) * (1 - ease(span(t, 4.56, 4.66))); if (p > 0 && p < 1) put(1070, 960, () => sheetAt(PAGE, hop([w.x, w.y, 30], [1066, 915, 60], p, 60), -S / 2, p, 24)); }
    put(1235, 940, () => lamp(1222, 930), 80);

    // Ablage: three lines, one for each part of life, and a folder for every matter
    put(1330, 1330, () => station("Ablage Hbf", 1290, 1200, 118, 56));
    [["Grandma", 1200, ["Pension", "Care home"]], ["My company", 1390, ["Taxes", "Office lease"]], ["Me", 1580, ["Health", "Flat"]]].forEach(([who, x, names]) => {
      put(x - 28, 1535, () => signpost(who, x - 34, 1500));
      names.forEach((n, j) => put(x - 66, 1625 + j * 150, () => folder(x - 66, 1625 + j * 150, n)));
    });

    // Dealefeld, the last station. Like Bielefeld, it does not exist.
    put(1575, 2115, () => house(1575, 2112, 74, 46, 58, "#8fb7cf"));
    put(1690, 2135, () => { for (const m of [-34, 34]) box(1690 + m, 2132, 5, 6, 6, 20, "#7d5233"); box(1690, 2132, 22, 98, 8, 98, PAPER, { width: 2 }); decal(pics.code, [1690 - 42, 2136, 113], [84, 0, 0], [0, 0, -84]); });
    put(1812, 2135, () => { for (const m of [-42, 42]) box(1812 + m, 2132, 5, 6, 6, 20, "#7d5233"); box(1812, 2132, 22, 118, 8, 98, "#a8713f", { width: 2 }); decal(todo, [1812 - 54, 2136, 115], [108, 0, 0], [0, 0, -88]); });
    put(1912, 2150, () => stand(pics.wave, [1912, 2160, 5], 100));
    put(1905, 2090, () => station("Dealefeld", 1916, 2085, 100, 72));
    put(1966, 2240, () => { box(1962, 2238, 0, 8, 34, 24, RED); });

    // The train
    const gone = [2110, 2265].filter((x) => s > x).length;
    const load = Math.round(ease(span(t, 2.02, 2.6)) * 7) - gone * 2;
    const cars = [[s, (p) => loco(p)], [s - 66, (p) => wagon(p, YELLOW, papers(load))], [s - 128, (p) => wagon(p, "#2f6fb2")]];
    for (const [q, build] of cars) { const p = on(q); put(p.x, p.y, () => build(p), 80); }
    // Sheets hop off into the right folder
    [[2110, 1625], [2265, 1775]].forEach(([from, y]) => { const p = span(s, from, from + 95), w = on(Math.min(s, from + 40) - 66); if (p > 0 && p < 1) put(1600, y + 40, () => sheetAt(PAGE, hop([w.x, w.y, 34], [1516, y, 66], p, 95), -S, p, 30)); });
    // Steam
    const speed = train(t + 0.02) - train(t - 0.02), c = on(s + 17);
    if (Math.abs(speed) > 4) for (let j = 0; j < 6; j++) { const u = ((calm.matches ? 0 : now * 0.8) + j / 6) % 1, b = on(s + 17 - u * 70); put(b.x + 3, b.y + 3, () => { const [sx, sy] = flat([b.x, b.y, 62 + u * 46]); ctx.beginPath(); ctx.arc(sx + Math.sin(j * 3 + u * 4) * 5, sy, 5 + u * 13, 0, 7); ctx.fillStyle = `rgb(255 255 255 / ${0.85 * (1 - u)})`; ctx.fill(); ctx.strokeStyle = `rgb(43 36 32 / ${0.5 * (1 - u)})`; ctx.lineWidth = 1.2; ctx.stroke(); }); }

    things.sort((a, b) => a.d - b.d).forEach((o) => o.fn());

    // Behind the text the toys fade out. The floor goes on, painted last and underneath.
    ctx.save(); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (wide) { ctx.globalCompositeOperation = "destination-out"; const g = ctx.createLinearGradient(W * 0.39, 0, W * 0.51, 0); g.addColorStop(0, "#000"); g.addColorStop(1, "transparent"); ctx.fillStyle = g; ctx.fillRect(0, 0, W * 0.51, H); }
    ctx.restore(); ctx.globalCompositeOperation = "destination-over";
    floor(cx, cy, Math.hypot(W, H) / k, k); ctx.globalCompositeOperation = "source-over";
  }
  const todo = sheet(432, 352, (c, W, H) => {
    c.fillStyle = "#24493a"; c.fillRect(0, 0, W, H); c.fillStyle = PAPER; c.font = `700 44px "Helvetica Neue", Arial, sans-serif`; c.fillText("To do", 32, 66);
    ["Pay Stadtstrom", "Object by 12 Feb", "Office lease?", "Dentist"].forEach((x, i) => { const y = 124 + i * 60; c.strokeStyle = c.fillStyle = i === 3 ? "#8fc3a2" : PAPER; c.lineWidth = 5; c.strokeRect(34, y - 24, 30, 30); c.font = `500 35px "Helvetica Neue", Arial, sans-serif`; c.fillText(x, 86, y + 4); if (i === 3) { c.beginPath(); c.moveTo(38, y - 12); c.lineTo(48, y); c.lineTo(70, y - 32); c.stroke(); } });
  });

  // ---- Scrolling ----
  let rests = [];
  function measure() {
    wide = matchMedia("(min-width: 961px)").matches;
    const r = canvas.getBoundingClientRect(); W = r.width; H = r.height;
    dpr = Math.min(devicePixelRatio || 1, 2);
    if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) { canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr); }
    // A section rests while its text stands still, and travels while the text moves on.
    const top = wide ? 0 : stage.offsetHeight + parseFloat(getComputedStyle(stage).top);
    rests = stops.map((el) => { const a = el.getBoundingClientRect().top + scrollY - top, text = el.firstElementChild.offsetHeight; return [a, a + Math.max(40, el.offsetHeight - text)]; });
    rests[0][0] = 0; dirty = true;
  }
  const still = [0, 1.55, 2.3, 3.2, 4.45, 5.4, 6]; // one good moment for each section
  function timeAt(y) {
    for (let i = rests.length - 1; i >= 0; i--) {
      const [a, b] = rests[i];
      if (y < a && i) continue;
      if (y <= b) return i + REST * clamp((y - a) / (b - a));
      return i + REST + (1 - REST) * (rests[i + 1] ? clamp((y - b) / (rests[i + 1][0] - b)) : 0);
    }
    return 0;
  }
  let t = null, visible = true, paused = false, clock = 0, last = 0;
  function frame(ms) {
    requestAnimationFrame(frame);
    const dt = Math.min(0.05, (ms - last) / 1000); last = ms;
    if (!visible) return;
    let goal = timeAt(scrollY);
    if (calm.matches) goal = still[Math.min(still.length - 1, Math.floor(goal + (1 - REST) / 2))];
    const before = t;
    t = t === null || calm.matches ? goal : Math.abs(goal - t) < 0.0004 ? goal : t + (goal - t) * (1 - Math.exp(-dt * 9));
    const alive = !calm.matches && !paused;
    if (alive) clock += dt;
    if (alive || dirty || t !== before) { dirty = false; draw(t, clock); }
  }
  new ResizeObserver(measure).observe(document.body); addEventListener("resize", measure); measure();
  new IntersectionObserver(([e]) => (visible = e.isIntersecting)).observe(stage);
  new MutationObserver(() => (dirty = true)).observe(document.documentElement, { attributeFilter: ["data-theme"] });
  const pause = stage.querySelector("button");
  pause.hidden = calm.matches;
  pause.addEventListener("click", () => { paused = !paused; pause.textContent = paused ? "Play" : "Pause"; });
  document.fonts?.ready.then(() => (dirty = true));
  requestAnimationFrame(frame);
  // For checks: draw one moment.
  window.express = { draw: (at) => draw(at, 1), get t() { return t; } };
})();
