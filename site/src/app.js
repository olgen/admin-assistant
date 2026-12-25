const root = document.documentElement;
const $ = (s) => document.querySelector(s);

// ---- Theme: dark until you choose ----
const video = $("video");
function filmTheme() {
  const file = video.dataset[root.dataset.theme];
  // A film that has started keeps its theme, so switching never restarts it.
  if (video.currentTime > 0) return;
  video.poster = file.replace(".mp4", ".webp");
  video.src = file;
}
$("#theme").addEventListener("click", () => {
  root.dataset.theme = root.dataset.theme === "dark" ? "light" : "dark";
  try { localStorage.setItem("look", root.dataset.theme); } catch { /* private window: lasts for this visit */ }
  filmTheme();
});
filmTheme();

// ---- Cases handled: they glide past behind a soft mask. Without this script, or with reduced motion, it is a plain list. ----
if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
  const box = $("#cases"), list = box.querySelector("ul"), pause = $("#cases-pause");
  // The list once more below itself, so the end runs into the start.
  for (const li of [...list.children]) { const twin = li.cloneNode(true); twin.setAttribute("aria-hidden", "true"); list.append(twin); }
  box.classList.add("gliding");
  pause.hidden = false;
  pause.addEventListener("click", () => { pause.textContent = box.classList.toggle("stopped") ? "Play" : "Pause"; });
}

// ---- Herr Stift signs the letter whenever it comes into view, and hops off again. Otherwise the letter is simply signed. ----
if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
  const sheet = $("#sheet"), signed = sheet.querySelector("img"), him = sheet.querySelector(".stift"), body = him.querySelector("svg");
  // The same letter without the signature lies on top, with a hole where he has already written. All in pixels of the picture (992 x 1404).
  const blank = Object.assign(new Image(992, 1404), { className: "unsigned", alt: "", loading: "lazy", src: signed.getAttribute("src").replace("-signed", "") });
  signed.after(blank);
  const L = 108, R = 366, line = (x) => 939 - (x - 117) * 0.071; // between the name and the stroke under it
  const mix = (a, b, t) => a + (b - a) * t, part = (t, a, b) => Math.min(1, Math.max(0, (t - a) / (b - a)));
  let run = 0;
  const moment = (t) => { // seconds; returns false when he is gone
    const name = part(t, 0.7, 2.7), stroke = part(t, 2.85, 3.25), aside = part(t, 3.35, 3.9), off = part(t, 5.9, 6.5);
    const x1 = mix(L, R, name), x2 = mix(L, R, stroke);
    const p = (...points) => points.map(([x, y]) => `${(x / 9.92).toFixed(2)}% ${(y / 14.04).toFixed(2)}%`).join(",");
    blank.style.clipPath = `polygon(evenodd, ${p([0, 0], [992, 0], [992, 1404], [0, 1404], [0, 0], [L, 870], [x1, 870], [x1, line(x1)], [x2, line(x2)], [x2, 956], [L, 956], [L, 870])})`;
    let x, y, lean = 16;
    if (t < 0.7) { const k = part(t, 0, 0.65); x = mix(900, 122, k); y = 930 - Math.abs(Math.sin(k * Math.PI * 2)) * 150; }
    else if (t < 2.78) { x = x1; y = 912 - Math.sin(t * 21) * 24 - name * 8; lean += Math.sin(t * 21) * 7; }
    else if (t < 3.35) { x = t < 2.85 ? mix(R, 138, part(t, 2.78, 2.85)) : mix(138, 326, stroke); y = 946 - (x - 138) * 0.092; lean = 24; }
    else { x = mix(326, 640, aside) + off * 420; y = mix(929, 960, aside) - Math.sin(aside * Math.PI) * 130 - Math.abs(Math.sin(off * Math.PI * 2)) * 120; lean = mix(16, 4, aside); }
    him.classList.toggle("done", t > 3.95 && t < 5.8);
    him.style.opacity = Math.min(part(t, 0, 0.2), 1 - part(t, 6.3, 6.5));
    him.style.transform = `translate(${x / 992 * sheet.clientWidth - him.clientWidth / 2}px, ${y / 1404 * sheet.clientHeight}px)`;
    body.style.transform = `rotate(${lean}deg)`;
    return t < 6.5;
  };
  const sign = () => {
    const mine = ++run, start = performance.now();
    him.hidden = false;
    requestAnimationFrame(function step(now) {
      if (mine !== run) return;
      if (moment(Math.max(0, now - start) / 1000 - 0.4)) return requestAnimationFrame(step);
      him.hidden = blank.hidden = true;
    });
  };
  // Unsigned until he has been there. Out of view, the letter goes back to unsigned, so he comes again.
  const spot = Object.assign(document.createElement("i"), { className: "spot" });
  sheet.append(spot);
  let seen = false;
  new IntersectionObserver(async ([e]) => {
    if (e.isIntersecting === seen) return;
    seen = e.isIntersecting;
    if (!seen) { run++; him.hidden = true; blank.hidden = false; blank.style.clipPath = ""; return; }
    try { await Promise.all([signed.decode(), blank.decode()]); } catch { blank.hidden = true; return; }
    if (seen) sign();
  }, { rootMargin: "0px 0px -8% 0px" }).observe(spot);
}

// ---- The folder ----
const templates = new Map([...document.querySelectorAll("template[data-file]")].map((t) => [t.dataset.file, t]));
document.addEventListener("click", (e) => {
  const path = e.target.closest("[data-open]")?.dataset.open;
  if (!path) return;
  const pane = $("#pane");
  pane.replaceChildren(templates.get(path).content.cloneNode(true));
  pane.scrollTop = 0;
  $("#path").textContent = path;
  for (const b of document.querySelectorAll(".tree [data-open]")) {
    const on = b.dataset.open === path;
    b.toggleAttribute("aria-current", on);
    if (on) for (let d = b.closest("details"); d; d = d.parentElement.closest("details")) d.open = true;
  }
  // On a phone the note is below the list.
  if (matchMedia("(max-width: 760px)").matches) $(".reader").scrollIntoView({ block: "start" });
});

// ---- Copy ----
$("#copy").addEventListener("click", async (e) => {
  const code = $(".code code");
  try {
    await navigator.clipboard.writeText(code.textContent);
    e.target.textContent = "Copied";
  } catch {
    getSelection().selectAllChildren(code);
    e.target.textContent = "Press ⌘C";
  }
  setTimeout(() => (e.target.textContent = "Copy"), 2000);
});

// ---- The drawer with the two pills ----
const drawer = $("#drawer");
function show(view) {
  if (!drawer.open) drawer.showModal();
  drawer.dataset.view = view;
  drawer.scrollTop = 0;
  drawer.querySelector(`.${view} h2`).focus({ preventScroll: true });
}
document.addEventListener("click", (e) => {
  const pill = e.target.closest("[data-pill]");
  if (pill) return show(pill.dataset.pill);
  const opener = e.target.closest("[data-drawer]");
  if (!opener) return;
  e.preventDefault();
  // A link to something behind the red pill goes straight there.
  show("red");
  const target = document.getElementById(opener.dataset.drawer);
  target.scrollIntoView({ block: "start", behavior: "instant" });
  target.querySelector("h2, h3").focus({ preventScroll: true });
});
// The levels behind the red pill: scroll inside the drawer and leave the address alone.
drawer.querySelector(".line").addEventListener("click", (e) => {
  const link = e.target.closest("a");
  if (!link) return;
  e.preventDefault();
  const level = drawer.querySelector(link.hash);
  level.scrollIntoView();
  level.querySelector("h2").focus({ preventScroll: true });
});
drawer.querySelector(".shut").addEventListener("click", () => drawer.close());
// A click beside the drawer closes it.
drawer.addEventListener("click", (e) => { if (e.target === drawer && e.clientY < drawer.getBoundingClientRect().top) drawer.close(); });
drawer.querySelector(".rest").addEventListener("click", (e) => {
  const resting = drawer.classList.toggle("resting");
  e.target.textContent = resting ? "Back to work" : "Give them a break";
});

// ---- The to-do list ----
const todos = $(".todos");
todos.addEventListener("change", () => {
  const left = todos.querySelectorAll("input:not(:checked)").length;
  $("#todo-left").textContent = left ? `${left} ${left === 1 ? "thing" : "things"} left.` : "All done. Santa is proud of you.";
});
