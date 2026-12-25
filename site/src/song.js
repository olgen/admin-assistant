// The song of the game: tune, band and robot singer, all made here from oscillators and noise.
// The words are in lyrics.txt. This takes a browser half a minute, so
// it runs only for "npm run site:media -- song", which writes assets/media/song.mp3 and song.json.
window.song = (() => {
  const BPM = 104, E8 = 60 / BPM / 2, BAR = 8 * E8; // times are in eighths, 8 to a bar
  const NAMES = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  const midi = (n) => NAMES[n[0]] + (n.includes("#") ? 1 : 0) + 12 * (Number(n.at(-1)) + 1);
  const hz = (m) => 440 * 2 ** ((m - 69) / 12);
  const CHORD = { G: ["G2", "B3", "D4", "G4"], C: ["C2", "C4", "E4", "G4"], D: ["D2", "A3", "D4", "F#4"], Em: ["E2", "B3", "E4", "G4"], Bm: ["B1", "B3", "D4", "F#4"], Am: ["A1", "A3", "C4", "E4"] };

  // A note is start, length (in eighths) and pitch. Lines are two bars long, in the chorus four, with room for the choir to answer.
  const PARTS = {
    Chorus: { chords: "C D Bm Em C D G D C D Bm Em C D G G", big: true, bars: 4, answer: "27 1 G5,28 1 G5,29 3 B5", lines: [
      "0 6 E5,6 5 G5,11 1 F#5,12 2 E5,14 6 F#5,20 2 D5,22 5 E5", "0 5 G5,5 1 F#5,6 6 E5,12 2 D5,14 6 F#5,20 2 A5,22 5 B5",
      "0 4 E5,4 2 G5,6 5 B5,11 1 A5,12 8 A5,20 2 F#5,22 5 G5", "0 4 B5,4 2 A5,6 5 G5,11 1 E5,12 6 F#5,18 4 A5,22 5 G5"] },
    Verse: { chords: "Em C G D Em C G D", lines: [
      "0 2 B4,2 1 B4,3 3 G4,6 1 A4,7 1 B4,8 2 G4,10 5 E4", "0 2 B4,2 1 B4,3 3 D5,6 1 B4,7 1 A4,8 2 G4,10 5 A4",
      "0 2 B4,2 1 B4,3 3 E5,6 1 D5,7 1 B4,8 2 G4,10 5 E4", "0 2 D5,2 1 D5,3 3 B4,6 1 G4,7 1 A4,8 2 B4,10 5 A4"] },
    Build: { chords: "C D Em D", build: true, lines: [
      "0 2 G4,2 2 C5,4 3 E5,8 1 D5,9 1 D5,10 2 E5,12 4 F#5", "0 2 E5,2 1 D5,3 4 B4,8 1 D5,9 1 E5,10 2 F#5,12 4 A5"] },
  };
  // Two bars of train and a chorus, then round and round from the first verse. The last chorus is a tone higher, because of course it is.
  const ORDER = [["Chorus", "Chorus"], ["Verse", "Verse 1"], ["Build", "Build-up"], ["Chorus", "Chorus"], ["Verse", "Verse 2"], ["Build", "Build-up"], ["Chorus", "Chorus", 2]];
  const INTRO = 2;

  function words(text) {
    const out = {}; let at;
    for (const raw of text.split("\n")) {
      const l = raw.trim(), h = /^\[(.+)\]$/.exec(l);
      if (h) out[(at = h[1])] = []; else if (l && l[0] !== "#" && at) out[at].push(l);
    }
    return out;
  }
  // More syllables than notes: the longest note is sung twice. Fewer: a short note joins the one before it.
  function fit(line, count) {
    const notes = line.split(",").map((n) => { const [at, len, p] = n.split(" "); return { at: Number(at), len: Number(len), m: midi(p) }; });
    while (notes.length < count) { const i = notes.reduce((b, n, k) => (n.len > notes[b].len ? k : b), 0), n = notes[i]; n.len /= 2; notes.splice(i + 1, 0, { at: n.at + n.len, len: n.len, m: n.m }); }
    while (notes.length > count && count) { let i = 1; for (let k = 2; k < notes.length; k++) if (notes[k].len < notes[i].len) i = k; notes[i - 1].len = notes[i].at + notes[i].len - notes[i - 1].at; notes.splice(i, 1); }
    return notes;
  }
  /** The plan of the song: which syllable is sung when. */
  function plan(text) {
    const W = words(text), lines = [], parts = []; let bar = INTRO;
    const split = (t) => t.trim().split(/\s+/).flatMap((w) => w.split("-").map((x, k, all) => ({ s: x, end: k === all.length - 1 })));
    for (const [kind, name, up = 0] of ORDER) {
      const p = PARTS[kind], size = p.bars ?? 2; parts.push({ ...p, kind, bar, up, calm: name === "Verse 1" });
      p.lines.forEach((tune, i) => {
        const full = W[name]?.[i]; if (!full) return;
        // Words in brackets at the end of a line are for the choir.
        const [, solo, choir] = /^(.*?)(\(.+\))?$/.exec(full), t0 = (bar + i * size) * BAR;
        const set = (words, notes, answer) => fit(notes, split(words).length).map((n, k) => { const y = split(words)[k]; return { ...n, t: t0 + n.at * E8, d: n.len * E8, text: y.s + (y.end ? " " : ""), s: y.s, answer }; });
        lines.push({ t: t0, end: t0 + size * BAR, big: p.big, up, notes: [...set(solo, tune, false), ...(choir && p.answer ? set(choir, p.answer, true) : [])] });
      });
      bar += p.lines.length * size;
    }
    return { lines, parts, bars: bar, loopStart: parts[1].bar * BAR, length: bar * BAR, beat: E8 * 2 };
  }

  // Three resonances make a vowel.
  const VOWEL = { a: [760, 1250, 2600], e: [540, 1850, 2550], i: [310, 2250, 3000], o: [480, 900, 2500], u: [330, 850, 2350], er: [490, 1350, 1700] };
  function vowels(s) {
    s = s.toLowerCase().replace(/[^a-zäöüß]/g, "");
    if (/^(the|a)$/.test(s)) return ["er"];
    if (/igh|i[ck]?[^aeiou]e$|^(i|my|by|climb)$|ei|^time/.test(s)) return ["a", "i"];
    if (/ay|ai|a[^aeiou]e$/.test(s)) return ["e", "i"];
    if (/ow|ou/.test(s)) return /snow|know|glow|low/.test(s) ? ["o", "u"] : ["a", "u"];
    if (/oo|ew|ü|^(to|through|you|do)$/.test(s)) return ["u"];
    if (/ee|ea|y$|^(be|we|me|he|she|e)$|ie/.test(s)) return ["i"];
    if (/er|ir|ur/.test(s)) return ["er"];
    if (/oa|o$|o[^aeiou]e$/.test(s)) return ["o", "u"];
    const m = /[aeiouäö]/.exec(s)?.[0]; return [{ u: "a", ä: "e", ö: "er" }[m] ?? m ?? "er"];
  }

  const Offline = window.OfflineAudioContext || window.webkitOfflineAudioContext, RATE = 44100;
  const finish = (ac) => new Promise((ok, no) => { ac.oncomplete = (e) => ok(e.renderedBuffer); ac.startRendering()?.catch?.(no); });

  // One section, without the final compressor. It starts one bar into its buffer and rings out at the end.
  function section(P, only) { // only: "voice" or "band", to compare their levels
    const rate = RATE, tail = 3.2;
    const ac = new Offline(2, Math.ceil((P.length + tail) * rate), rate);
    const gain = (v, to) => { const g = ac.createGain(); g.gain.value = v; g.connect(to); return g; };
    const filter = (type, f, q, to) => { const b = ac.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; b.connect(to); return b; };
    const pan = (v, to) => { const p = ac.createStereoPanner(); p.pan.value = v; p.connect(to); return p; };
    let seed = 7; const noiseSample = () => ((seed = (seed * 16807) % 2147483647) / 1073741823.5) - 1;
    const noise = ac.createBuffer(1, rate, rate); noise.getChannelData(0).forEach((_, i, d) => (d[i] = noiseSample()));

    const glue = gain(0.25, ac.destination); // quiet, so nothing clips before the end
    const nowhere = gain(0, ac.destination), stage = only === "voice" ? nowhere : glue, booth = only === "band" ? nowhere : glue;
    const hall = ac.createConvolver(), room = ac.createBuffer(2, rate * 2.8, rate);
    for (const c of [0, 1]) room.getChannelData(c).forEach((_, i, d) => (d[i] = noiseSample() * (1 - i / d.length) ** 3.2));
    hall.buffer = room; hall.connect(gain(0.6, glue));
    const echo = ac.createDelay(1); echo.delayTime.value = E8 * 1.5; const back = gain(0.34, echo); echo.connect(back); echo.connect(gain(0.5, glue));
    // The band ducks a little under every kick, that is the pumping.
    const band = gain(1, stage), drums = gain(0.9, stage);
    const osc = (type, f, t, d, to, detune = 0) => { const o = ac.createOscillator(); o.type = type; o.frequency.value = f; o.detune.value = detune; o.connect(to); o.start(t); o.stop(t + d); return o; };
    const env = (t, d, v, to, a = 0.005, r = 0.06) => { const g = gain(0, to); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + a); g.gain.setValueAtTime(v, Math.max(t + a, t + d - r)); g.gain.linearRampToValueAtTime(0, t + d); return g; };
    const pluck = (t, d, v, to) => { const g = gain(0, to); g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.0006, t + d); return g; };
    const hiss = (t, d, v, type, f, q, to) => { const s = ac.createBufferSource(); s.buffer = noise; s.connect(filter(type, f, q, pluck(t, d, v, to))); s.start(t, (t * 0.37) % 0.6, d); };

    const kick = (t, v = 0.85) => { const o = osc("sine", 150, t, 0.34, pluck(t, 0.34, v, drums)); o.frequency.setValueAtTime(155, t); o.frequency.exponentialRampToValueAtTime(44, t + 0.11); band.gain.setValueAtTime(0.55, t); band.gain.linearRampToValueAtTime(1, t + E8 * 1.5); };
    const snare = (t, v = 0.42) => { hiss(t, 0.2, v, "bandpass", 1900, 0.6, drums); hiss(t, 0.28, v * 0.35, "highpass", 3000, 0.5, hall); osc("triangle", 190, t, 0.1, pluck(t, 0.1, v * 0.6, drums)); };
    // choo-ka-choo-ka: the hi-hat is a steam engine
    const puffL = pan(-0.25, drums), puffR = pan(0.25, drums);
    const chugga = (bar, v) => { for (let i = 0; i < 16; i++) { const t = bar * BAR + i * E8 / 2; i % 4 === 0 ? hiss(t, 0.11, v * 1.2, "bandpass", 1300, 0.8, puffL) : i % 4 === 2 ? hiss(t, 0.08, v, "bandpass", 2600, 0.9, puffR) : hiss(t, 0.04, v * 0.5, "highpass", 6500, 0.5, puffR); } };
    const bells = (bar, v) => { for (let i = 0; i < 8; i++) hiss(bar * BAR + i * E8, i % 2 ? 0.05 : 0.1, i % 2 ? v * 0.6 : v, "bandpass", 8200, 7, drums); };

    const padF = filter("lowpass", 1500, 0.4, band); padF.connect(gain(0.35, hall));
    const chordAt = (bar, name, how) => {
      const up = how.up ?? 0, t = bar * BAR, [root, ...tones] = CHORD[name], low = hz(midi(root) + up), hz2 = (n) => hz(midi(n) + up);
      if (how.big) for (const n of tones) for (const d of [-14, 13]) osc("sawtooth", hz2(n) * 2, t, BAR + 0.2, env(t, BAR + 0.2, 0.013, padF, 0.12, 0.2), d);
      if (how.calm) { // only pads, a long low note and slow bells
        for (const n of tones) for (const d of [-9, 8]) osc("sawtooth", hz2(n), t, BAR + 0.3, env(t, BAR + 0.3, 0.024, padF, 0.25, 0.3), d);
        osc("triangle", low, t, BAR, env(t, BAR, 0.2, band, 0.03, 0.2));
        for (let i = 0; i < 4; i++) { const at = t + i * 2 * E8, f = hz2(tones[[0, 2, 1, 2][i]]) * 2; osc("sine", f, at, 1.1, pluck(at, 1.1, 0.06, hall)); osc("sine", f, at, 0.9, pluck(at, 0.9, 0.045, band)); }
        return;
      }
      for (const n of tones) for (const d of [-9, 8]) osc("sawtooth", hz2(n), t, BAR + 0.12, env(t, BAR + 0.12, how.big ? 0.042 : 0.02, padF, 0.06, 0.12), d);
      const bf = filter("lowpass", how.big ? 720 : 480, 3, band);
      for (let i = 0; i < 8; i++) { const f = i % 2 ? low * 2 : low, bt = t + i * E8; osc("sawtooth", f, bt, E8 * 0.9, env(bt, E8 * 0.85, how.big ? 0.22 : 0.14, bf, 0.004, 0.05)); osc("sine", f, bt, E8 * 0.9, env(bt, E8 * 0.85, how.big ? 0.17 : 0.11, band, 0.004, 0.05)); }
      const send = gain(1, band); send.connect(gain(0.3, echo));
      const run = [0, 1, 2, 1, 2, 0, 1, 2];
      for (let i = 0; i < 16; i++) { if (!how.big && i % 2) continue; const m = up + midi(tones[run[(i + bar * 3) % 8]]) + (i % 8 > 4 ? 24 : 12), at = t + i * E8 / 2; osc("square", hz(m), at, 0.2, pluck(at, 0.2, 0.03, send)); }
    };

    // The singer: one voice that glides from note to note through three resonances.
    function sing(line, shift, level, side) {
      if (!line.notes.length) return;
      const main = pan(side, gain(level, booth)); main.connect(gain(0.5, hall)); main.connect(gain(0.2, echo));
      const T0 = line.notes[0].t, end = line.notes.at(-1).t + line.notes.at(-1).d;
      const throat = gain(0, main), bands = [0, 1, 2].map((k) => { const g = gain([1, 0.75, 0.4][k], throat); return filter("bandpass", 500, [6, 9, 10][k], g); });
      const chest = filter("lowpass", 420, 0.5, gain(0.22, throat));
      const wob = ac.createOscillator(), depth = ac.createGain(); wob.frequency.value = 5.4; wob.connect(depth); depth.gain.value = 0; wob.start(T0); wob.stop(end + 0.1);
      for (const [type, det, v] of [["sawtooth", -5, 0.5], ["sawtooth", 6, 0.5], ["square", 0, 0.22]]) {
        const o = ac.createOscillator(), g = ac.createGain(); o.type = type; o.detune.value = det; g.gain.value = v; o.connect(g); bands.forEach((b) => g.connect(b)); g.connect(chest); depth.connect(o.detune);
        line.notes.forEach((n, i) => { const f = hz(shift(n.m)); i ? o.frequency.setTargetAtTime(f, n.t - 0.012, 0.016) : o.frequency.setValueAtTime(f, T0); });
        o.start(T0); o.stop(end + 0.1);
      }
      line.notes.forEach((n) => {
        const v = vowels(n.s), long = n.d > 0.5, stop = n.t + n.d;
        bands.forEach((b, k) => { b.frequency.setTargetAtTime(VOWEL[v[0]][k], n.t - 0.02, 0.02); if (v[1]) b.frequency.setTargetAtTime(VOWEL[v[1]][k], n.t + n.d * 0.55, 0.06); });
        throat.gain.setTargetAtTime(0.95, n.t, 0.014); throat.gain.setTargetAtTime(0, stop - 0.05, 0.016);
        depth.gain.setTargetAtTime(0, n.t, 0.02); if (long) depth.gain.setTargetAtTime(26, n.t + 0.24, 0.14);
        const c = n.s.toLowerCase().replace(/[^a-z]/g, ""); // the hiss and click of the first letters
        if (/^(s|ch|t|f|sh|z|c|k|p|st|x)/.test(c)) hiss(Math.max(0, n.t - 0.05), /^(s|ch|sh|f)/.test(c) ? 0.11 : 0.05, 0.2, "bandpass", /^s/.test(c) ? 6200 : 3300, 1, main);
      });
    }
    const SCALE = [0, 2, 4, 6, 7, 9, 11]; // G major
    const third = (m) => { let n = m - 3; while (!SCALE.includes(n % 12)) n--; return n; };
    for (const l of P.lines) {
      const solo = { notes: l.notes.filter((n) => !n.answer) }, choir = { notes: l.notes.filter((n) => n.answer) }, up = l.up;
      sing(solo, (m) => m - 12 + up, l.big ? 1.25 : 1, 0);
      if (l.big) { sing(solo, (m) => third(m) - 12 + up, 0.6, -0.5); sing(solo, (m) => m + up, 0.42, 0.5); }
      for (const [f, v, side] of [[(m) => m - 12, 0.75, -0.7], [(m) => third(m) - 12, 0.75, 0.7], [(m) => third(third(m)) - 12, 0.6, -0.3], [(m) => m, 0.35, 0.3]]) sing(choir, (m) => f(m) + up, v, side);
    }
    // Bells double the tune of the chorus.
    for (const l of P.lines.filter((x) => x.big)) for (const n of l.notes) for (const [k, v] of [[2, 0.05], [5.4, 0.018]]) osc("sine", hz(n.m + l.up) * k, n.t, 0.9, pluck(n.t, 0.9, v, hall));

    const whistle = (t, v) => { for (const n of ["D5", "F#5", "A5", "B5"]) { const g = env(t, 0.9, v, hall, 0.05, 0.4), o = osc("triangle", hz(midi(n)), t, 0.9, g); o.frequency.setValueAtTime(hz(midi(n)) * 0.94, t); o.frequency.linearRampToValueAtTime(hz(midi(n)), t + 0.09); o.frequency.setValueAtTime(hz(midi(n)), t + 0.6); o.frequency.linearRampToValueAtTime(hz(midi(n)) * 0.92, t + 0.9); } };
    if (P.intro) { for (let b = 0; b < INTRO; b++) { chugga(b, 0.2 + b * 0.05); chordAt(b, b ? "D" : "G", {}); } whistle(BAR, 0.1); for (let i = 0; i < 4; i++) snare(BAR + (4 + i) * E8, 0.16 + i * 0.07); }
    for (const p of P.parts) {
      p.chords.split(" ").forEach((c, i) => {
        const bar = p.bar + i, t = bar * BAR, last = i === p.chords.split(" ").length - 1;
        chordAt(bar, c, p); chugga(bar, p.big ? 0.2 : p.calm ? 0.09 : 0.18); if (p.big) bells(bar, 0.3);
        if (p.calm) { if (last) for (let k = 0; k < 4; k++) snare(t + (4 + k) * E8, 0.08 + k * 0.05); }
        else if (!p.build) { for (const b of [0, 2, 4, 6]) kick(t + b * E8, p.big ? 0.85 : 0.6); for (const b of [2, 6]) snare(t + b * E8, p.big ? 0.42 : 0.24); }
        else { for (const b of i < 2 ? [0, 4] : [0, 2, 4, 6]) kick(t + b * E8); const n = [4, 4, 8, 16][i]; for (let k = 0; k < n; k++) snare(t + k * 8 * E8 / n, 0.1 + 0.06 * i + 0.1 * k / n); }
        if (p.build && last) whistle(t + 4 * E8, 0.09);
      });
      if (p.big) hiss(p.bar * BAR, 1.8, 0.24, "highpass", 4200, 0.4, drums);
    }
    return finish(ac);
  }

  /** The whole song. The sections are made on their own (a browser gets very slow with all notes at once), laid over each other, then compressed. */
  async function render(text, only) { // only: "voice" or "band", to compare their levels
    const P = plan(text), rate = RATE, n = Math.ceil((P.length + 4) * rate), mix = new Offline(2, n, rate), sum = mix.createBuffer(2, n, rate);
    const jobs = [{ at: 0, plan: { parts: [], lines: [], length: INTRO * BAR, intro: true } }, ...P.parts.map((p) => {
      const at = (p.bar - 1) * BAR, end = (p.bar + p.chords.split(" ").length) * BAR;
      const lines = P.lines.filter((l) => l.t >= p.bar * BAR - 0.01 && l.t < end - 0.01).map((l) => ({ ...l, notes: l.notes.map((x) => ({ ...x, t: x.t - at })) }));
      return { at, plan: { parts: [{ ...p, bar: 1 }], lines, length: end - at } };
    })];
    const next = async () => { for (let j; (j = jobs.shift()); ) { const b = await section(j.plan, only), from = Math.round(j.at * rate); for (const c of [0, 1]) { const d = b.getChannelData(c), o = sum.getChannelData(c); for (let i = 0; i < d.length && from + i < n; i++) o[from + i] += d[i]; } } };
    await Promise.all([next(), next(), next(), next()]);
    const src = mix.createBufferSource(), up = mix.createGain(), glue = mix.createDynamicsCompressor(), out = mix.createGain();
    up.gain.value = 4; glue.threshold.value = -9; glue.ratio.value = 2.5; glue.attack.value = 0.005; glue.release.value = 0.16; out.gain.value = 0.55;
    src.buffer = sum; src.connect(up).connect(glue).connect(out).connect(mix.destination); src.start();
    const buffer = await finish(mix);
    // What still rings after the last bar belongs over the start of the loop.
    const from = Math.floor(P.length * rate), into = Math.floor(P.loopStart * rate);
    for (const c of [0, 1]) { const d = buffer.getChannelData(c); for (let i = 0; from + i < d.length; i++) d[into + i] += d[from + i] * Math.min(1, i / 400); }
    return { ...P, buffer };
  }
  return { render, plan };
})();
