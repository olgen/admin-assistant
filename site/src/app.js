const root = document.documentElement;
const $ = (s) => document.querySelector(s);

// ---- Theme: follows the system until you choose ----
const video = $("video");
function filmTheme() {
  const file = video.dataset[root.dataset.theme];
  // A film that has started keeps its theme, so switching never restarts it.
  if (video.currentTime > 0) return;
  video.poster = file.replace(".mp4", ".webp");
  video.src = file;
}
const saved = () => { try { return localStorage.getItem("theme"); } catch { return null; } };
$("#theme").addEventListener("click", () => {
  root.dataset.theme = root.dataset.theme === "dark" ? "light" : "dark";
  try { localStorage.setItem("theme", root.dataset.theme); } catch { /* private window: lasts for this visit */ }
  filmTheme();
});
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", (e) => {
  if (saved()) return;
  root.dataset.theme = e.matches ? "dark" : "light";
  filmTheme();
});
filmTheme();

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
