// Feed the Monster. The torch follows the pointer; letters go into the mouth by click or by drag.
const $ = (s) => document.querySelector(s);
const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
const hall = $("#hall"), monster = $("#monster"), speech = $("#speech span"), mat = $("#mat");
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const LETTERS = [
  { from: "Stadtstrom", sub: "Mahnung!", c: "#b3131e", says: "Mmh, late fees. 84.20 EUR by 20 January. Scan my code with your banking app and it’s gone." },
  { from: "Kasse Nord", sub: "Bescheid", c: "#1c7a5a", says: "Chewy. They used your old income. Object by 12 February. I wrote it. Read it, say yes, I sign and post it." },
  { from: "Finanzamt Musterstadt", sub: "Steuer", c: "#1d1410", says: "Spicy! ELSTER form is filled in. You press send. I’m a monster, not a criminal." },
  { from: "Amtsgericht", sub: "Zustellung", c: "#1d1410", yellow: true, says: "THE YELLOW ONE. Vintage. The date on the envelope starts the deadline. I wrote it down. Breathe." },
  { from: "Beispiel Wohnen", sub: "Mieterhöhung", c: "#2059a8", says: "Tastes like landlord. The same one as your office, by the way. Checked the date, filed the letter." },
  { from: "Schuhparadies", sub: "412 newsletters", c: "#a32a86", says: "Junk food. All 412. You said yes, so: unsubscribed, archived. I feel sick. Worth it." },
];
let eaten = 0, busy = false, quiet = false; // quiet: moving the focus does not move the torch

LETTERS.forEach((l, i) => {
  const li = document.createElement("li"), b = document.createElement("button");
  b.type = "button"; b.className = `letter${l.yellow ? " yellow" : ""}`; b.style.setProperty("--r", `${[-6, 4, -3, 5, -5, 3][i]}deg`); b.style.setProperty("--c", l.c);
  b.innerHTML = `<b>${l.from}</b><small>${l.sub}</small>`; b.setAttribute("aria-label", `Feed the letter from ${l.from}, ${l.sub}`);
  li.append(b); mat.append(li); hold(b, l);
});

function say(html) { speech.classList.remove("pop"); void speech.offsetWidth; speech.innerHTML = html; speech.classList.add("pop"); }

function mouth() { const r = monster.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height * 0.71, near: r.width * 0.48 }; }

function hold(b, letter) {
  let from = null, moved = false;
  b.addEventListener("pointerdown", (e) => { if (busy || e.button) return; from = { x: e.clientX, y: e.clientY }; moved = false; b.setPointerCapture(e.pointerId); });
  b.addEventListener("pointermove", (e) => {
    if (!from) return; const x = e.clientX - from.x, y = e.clientY - from.y;
    if (!moved && Math.hypot(x, y) < 7) return;
    moved = true; b.classList.add("held"); b.style.transform = `translate(${x}px, ${y}px) rotate(${x / 40}deg)`;
    const m = mouth(); monster.classList.toggle("open", Math.hypot(e.clientX - m.x, e.clientY - m.y) < m.near * 1.5);
  });
  const drop = (e) => {
    if (!from) return; from = null; const m = mouth(), close = Math.hypot(e.clientX - m.x, e.clientY - m.y) < m.near;
    b.classList.remove("held");
    if (moved && e.type === "pointerup" && close) return feed(b, letter);
    b.style.transform = ""; if (!busy) monster.classList.remove("open");
  };
  b.addEventListener("pointerup", drop); b.addEventListener("pointercancel", drop);
  // A plain click or the keyboard feeds, too. After a drag the click that follows is ignored.
  b.addEventListener("click", () => { if (moved) { moved = false; return; } feed(b, letter); });
}

async function feed(b, letter) {
  if (busy || b.disabled) return; busy = true;
  const a = b.getBoundingClientRect(), m = mouth(), copy = b.cloneNode(true);
  copy.classList.add("fly"); copy.setAttribute("aria-hidden", "true"); copy.tabIndex = -1; Object.assign(copy.style, { left: `${a.left}px`, top: `${a.top}px`, width: `${a.width}px`, height: `${a.height}px`, transform: "none" }); document.body.append(copy);
  b.disabled = true; b.style.transform = ""; monster.classList.add("open"); hall.classList.add("fed"); say("");
  aim(m.x, m.y);
  const dx = m.x - a.left - a.width / 2, dy = m.y - a.top - a.height / 2;
  await copy.animate([{ transform: "none" }, { transform: `translate(${dx * 0.6}px, ${dy - 120}px) rotate(200deg) scale(.95)`, offset: 0.6 }, { transform: `translate(${dx}px, ${dy}px) rotate(380deg) scale(.25)` }], { duration: calm ? 1 : 620, easing: "ease-in" }).finished;
  copy.remove(); monster.classList.remove("open"); monster.classList.add("chew"); crumbs(m, letter);
  await wait(calm ? 100 : 1220); monster.classList.remove("chew");
  eaten++; $("#fear").value = LETTERS.length - eaten; say(letter.says);
  busy = false; aim(m.x, m.y - 60); quiet = true;
  const next = mat.querySelector("button:not([disabled])"); if (document.activeElement === document.body && next) next.focus({ preventScroll: true });
  quiet = false;
  if (eaten === LETTERS.length) { busy = true; await wait(calm ? 500 : 3600); full(); }
}

function crumbs(m, letter) {
  if (calm) return; const r = hall.getBoundingClientRect();
  for (let i = 0; i < 34; i++) {
    const c = document.createElement("i"), w = 7 + Math.random() * 14; c.className = "crumb"; Object.assign(c.style, { left: `${m.x - r.left}px`, top: `${m.y - r.top}px`, width: `${w}px`, height: `${w * 0.65}px`, background: letter.yellow ? "#ffcf1c" : i % 5 ? "#fffaf0" : letter.c }); hall.append(c);
    const x = (Math.random() - 0.5) * 620, y = -60 - Math.random() * 200;
    c.animate([{ transform: "none" }, { transform: `translate(${x * 0.6}px, ${y}px) rotate(${x}deg)`, offset: 0.35, easing: "ease-in" }, { transform: `translate(${x}px, ${260 + Math.random() * 120}px) rotate(${x * 3}deg)`, opacity: 0.9 }], { duration: 900 + Math.random() * 900, delay: Math.random() * 850, easing: "ease-out", fill: "backwards" }).finished.then(() => c.remove());
  }
}

function full() {
  hall.classList.add("lit", "full"); $("#lamp").hidden = true; $("#lamp").style.display = "none";
  crumbs({ x: innerWidth / 2, y: mouth().y - 160 }, { yellow: true });
  monster.setAttribute("aria-label", "The monster is full and happy.");
  say("BUUURP. That was all? No more Briefangst. I could do this every day.<br><a class='reward' href='#adopt'>Keep me</a>");
}

// ---- Torch and eyes ----
let goal = null;
function aim(x, y) { goal = { x, y }; }
function look(x, y) {
  const r = hall.getBoundingClientRect(); hall.style.setProperty("--x", `${x - r.left}px`); hall.style.setProperty("--y", `${y - r.top}px`);
  const m = monster.getBoundingClientRect(), dx = x - m.left - m.width / 2, dy = y - m.top - m.height * 0.4, d = Math.hypot(dx, dy) || 1, k = Math.min(23, d / 9);
  $("#pupils").setAttribute("transform", `translate(${(dx / d) * k} ${(dy / d) * k})`);
}
hall.addEventListener("pointermove", (e) => { aim(e.clientX, e.clientY); });
mat.addEventListener("focusin", (e) => { if (quiet || !e.target.matches(":focus-visible")) return; const r = e.target.getBoundingClientRect(); aim(r.left + r.width / 2, r.top + r.height / 2); });
let at = null;
(function follow() {
  if (goal) { at ??= { ...goal }; const f = calm ? 1 : 0.16; at.x += (goal.x - at.x) * f; at.y += (goal.y - at.y) * f; if (Math.hypot(goal.x - at.x, goal.y - at.y) > 0.4) look(at.x, at.y); }
  requestAnimationFrame(follow);
})();
{ const m = mouth(); aim(m.x, m.y - 60); at = { x: m.x - 1, y: m.y }; look(m.x, m.y - 60); }

$("#lamp").addEventListener("click", (e) => { const on = hall.classList.toggle("lit"); e.currentTarget.setAttribute("aria-pressed", on); e.currentTarget.textContent = on ? "Turn it off, I’m brave" : "Turn on the light, coward"; if (!eaten) say(on ? "Hey! My eyes!" : "Much better."); });
$("#copy").onclick = async (e) => { const b = e.currentTarget; try { await navigator.clipboard.writeText($(".term code").textContent); b.textContent = "Copied"; } catch { getSelection().selectAllChildren($(".term code")); b.textContent = "Press ⌘C"; } setTimeout(() => (b.textContent = "Copy"), 2000); };
