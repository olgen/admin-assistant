// The music of the whole page: one player, a switch and the line that is being sung. The game uses it too.
// Browsers allow sound only after a click, tap or key. Where they block it, the first one starts the song.
window.music = (() => {
  const bar = document.querySelector("#music"), button = bar.querySelector("button"), label = button.querySelector("span"), lyric = bar.querySelector("p");
  const audio = new Audio(); audio.loop = true; audio.volume = 0.5;
  let on = true, waiting = false, song;
  try { on = localStorage.getItem("music") !== "off"; } catch { /* private window */ }
  audio.preload = on ? "auto" : "none"; audio.src = "assets/media/song.mp3";
  fetch("assets/media/song.json").then((r) => r.json()).then((s) => (song = s), () => {}); // without it there is music, but no words

  function paint() {
    bar.dataset.state = !on ? "off" : waiting ? "waiting" : "on";
    label.textContent = !on ? "Music off" : waiting ? `${matchMedia("(hover: none)").matches ? "Tap" : "Click"} for music` : "Music on";
    button.setAttribute("aria-pressed", on && !waiting);
  }
  async function play() {
    if (!on || document.hidden || document.documentElement.classList.contains("gift")) return; // wrapped presents are silent
    try { await audio.play(); waiting = false; } catch (e) { if (e.name === "NotAllowedError") waiting = true; }
    paint();
  }
  function turn(want) {
    on = want; try { localStorage.setItem("music", on ? "on" : "off"); } catch { /* lasts for this visit */ }
    if (on) play(); else { waiting = false; audio.pause(); }
    paint();
  }
  button.addEventListener("click", () => turn(!on || waiting));
  // These buttons decide for themselves.
  for (const kind of ["pointerup", "keydown"]) addEventListener(kind, (e) => { if (waiting && !e.target.closest?.("#music button, #game-quiet, #game-play")) play(); }, true);
  // It plays on in a hidden tab, but never starts in one. Phones may stop it themselves; coming back starts it again.
  document.addEventListener("visibilitychange", () => { if (!document.hidden && audio.paused) play(); });

  let shown = "";
  setInterval(() => {
    const t = audio.currentTime, l = audio.paused || !song ? null : song.lines.find((x) => t >= x.t - 0.15 && t < x.end - 0.15), text = l?.text ?? "";
    if (text === shown) return;
    shown = text; if (text) lyric.textContent = text; bar.classList.toggle("singing", !!text);
  }, 80);

  // The open drawer makes everything outside it unreachable, so the switch moves in.
  const drawer = document.querySelector("#drawer"), home = bar.parentElement;
  const dock = (place) => (place ?? home).append(bar);
  new MutationObserver(() => dock(drawer.open ? drawer : null)).observe(drawer, { attributeFilter: ["open"] });

  bar.hidden = false; paint(); play();
  return {
    get on() { return on; }, get waiting() { return waiting; }, get time() { return audio.paused ? null : audio.currentTime; }, audio, turn,
    /** The game in full screen hides the rest of the page, so it takes the switch along. */
    dock,
    /** The present is open: on, from the first "Choo-oo", as the song fades in very slowly. */
    begin() { audio.currentTime = Math.max(0, (song?.lines[0].t ?? 7) - 0.6); turn(true); },
    /** For the game: music on, and if the song has only just begun, straight to the chorus. */
    chorus() { if (audio.currentTime < 3 && song) audio.currentTime = song.start; turn(true); },
  };
})();
