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
  try { localStorage.setItem("theme", root.dataset.theme); } catch { /* private window: lasts for this visit */ }
  filmTheme();
});
filmTheme();

// ---- Cases handled: one at a time. Without this script, or with reduced motion, it is a plain list. ----
if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
  const box = $("#cases"), items = [...box.querySelectorAll("li")], pause = $("#cases-pause");
  let at = 0, stopped = false;
  box.classList.add("turning");
  items[0].classList.add("on");
  pause.hidden = false;
  setInterval(() => {
    if (stopped || document.hidden || box.matches(":hover")) return;
    items[at].classList.remove("on");
    items[(at = (at + 1) % items.length)].classList.add("on");
  }, 2800);
  pause.addEventListener("click", () => { stopped = !stopped; pause.textContent = stopped ? "Play" : "Pause"; });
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
  drawer.dataset.view = view;
  drawer.scrollTop = 0;
  drawer.querySelector(`.${view === "ask" ? "choice" : view} h2`).focus({ preventScroll: true });
}
document.addEventListener("click", (e) => {
  const pill = e.target.closest("[data-pill]");
  if (pill) return show(pill.dataset.pill);
  const opener = e.target.closest("[data-drawer]");
  if (!opener) return;
  e.preventDefault();
  drawer.showModal();
  if (!opener.dataset.drawer) return show("ask");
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
