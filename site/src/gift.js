// The present over the page: first visit only (the script in <head> decides), or any time with ?gift in the address.
// Opening it is the click browsers want before they allow sound, so the music starts here.
(() => {
  const gift = document.querySelector("#gift"), root = document.documentElement;
  if (!root.classList.contains("gift")) return;
  const $ = (q) => gift.querySelector(q), box = $(".box"), calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let opening = false;

  async function open(loud) {
    if (opening) return;
    opening = true; gift.classList.add("opening");
    try { localStorage.setItem("opened", "1"); } catch { /* it comes back next time */ }
    root.classList.remove("gift"); // from here on the music may play
    if (loud) { window.game?.whistle(); window.music.begin(); } else window.music.turn(false);

    const move = (el, frames, delay, duration, easing = "ease-in-out") => el.animate(frames, { delay, duration, easing, fill: "both" });
    if (calm) await move(gift, [{ opacity: 1 }, { opacity: 0 }], 0, 400).finished;
    else {
      // The tag drops, the bow comes undone, the ribbons slide off.
      move($(".tag"), [{}, { transform: "translate(-50%, 90vh) rotate(24deg)" }], 0, 650, "cubic-bezier(.5, 0, .9, .5)");
      move($(".bow .left"), [{}, { transform: "rotate(-25deg) scale(1.12)", offset: 0.35 }, { transform: "rotate(30deg) scale(0)" }], 150, 620);
      move($(".bow .right"), [{}, { transform: "rotate(25deg) scale(1.12)", offset: 0.35 }, { transform: "rotate(-30deg) scale(0)" }], 150, 620);
      move($(".bow .ends"), [{}, { transform: "scale(1.15, 1.5)", offset: 0.5 }, { transform: "scale(.2, 0)" }], 150, 620);
      move($(".bow .knot"), [{}, { transform: "scale(1.25)", offset: 0.6 }, { transform: "scale(0) rotate(90deg)" }], 300, 600);
      for (const [side, to] of [["n", "0, -101%"], ["s", "0, 101%"], ["w", "-101%, 0"], ["e", "101%, 0"]]) move($(`.ribbon.${side}`), [{}, { transform: `translate(${to})` }], 650, 520, "cubic-bezier(.6, 0, .9, .6)");
      // We lean in until the present fills the window. Then the floor can go, and the paper folds open.
      const r = box.getBoundingClientRect(), fill = Math.max(innerWidth / r.width, innerHeight / r.height) * 1.03, dy = innerHeight / 2 - (r.top + r.height / 2);
      const lean = move(box, [{}, { transform: `translateY(${dy}px) scale(${fill})` }], 750, 850);
      lean.onfinish = () => { gift.classList.add("full"); burst(); };
      let last;
      for (const [side, axis, turn, delay] of [["n", "X", -105, 1620], ["s", "X", 105, 1700], ["w", "Y", 105, 1860], ["e", "Y", -105, 1940]]) {
        const flap = $(`.flap.${side}`);
        last = move(flap, [{ transform: `rotate${axis}(0deg)` }, { transform: `rotate${axis}(${turn}deg)` }], delay, 1050, "cubic-bezier(.5, 0, .7, .4)");
        move(flap.firstElementChild, [{ opacity: 0 }, { opacity: 0.55 }], delay, 1050);
      }
      await Promise.race([last.finished, new Promise((ok) => setTimeout(ok, 6000))]); // whatever happens, the page must appear
    }
    gift.close(); gift.remove();
  }

  // Stars, scraps of paper and the letters you forgot about
  function burst() {
    const cy = innerHeight * 0.4;
    for (let i = 0; i < 34; i++) {
      const bit = document.createElement("i"), kind = i % 4 === 0 ? "mail" : i % 4 === 1 ? "star" : "scrap", a = Math.random() * Math.PI * 2, far = (0.25 + Math.random() * 0.5) * Math.max(innerWidth, innerHeight), spin = (Math.random() - 0.5) * 900;
      bit.className = `bit ${kind}`; bit.style.cssText = `left:${innerWidth / 2}px;top:${cy}px;--c:${["#c8321f", "#f5c51f", "#3f7354", "#fffdf6"][i % 5 % 4]}`; gift.append(bit);
      const x = Math.cos(a) * far, y = Math.sin(a) * far * 0.7;
      bit.animate([{ transform: "translate(-50%, -50%) scale(.2)", opacity: 1 }, { transform: `translate(${x * 0.8}px, ${y * 0.8 - 60}px) rotate(${spin * 0.7}deg) scale(1.1)`, opacity: 1, offset: 0.6 }, { transform: `translate(${x}px, ${y + 160}px) rotate(${spin}deg) scale(1)`, opacity: 0 }], { duration: 1150 + Math.random() * 300, easing: "cubic-bezier(.1, .7, .5, 1)", fill: "both" });
    }
  }

  $(".open").addEventListener("click", () => open(true));
  $(".quiet").addEventListener("click", () => open(false));
  gift.addEventListener("cancel", (e) => { e.preventDefault(); open(false); });
  gift.showModal();
})();
