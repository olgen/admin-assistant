// An incoming letter as HTML: used for the letter images and, live, in the film.

export const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const marks = (s) => esc(s).replace(/\[\[(.+?)\]\]/g, "<mark>$1</mark>");

const SHAPES = {
  wave: '<path d="M4 30c8-16 16-16 20-6s12 10 20-6v22H4z"/><circle cx="33" cy="11" r="6"/>',
  bolt: '<path d="M27 3 9 28h12l-4 18 21-27H25z"/>',
  house: '<path d="M24 5 4 22v21h14V29h12v14h14V22z"/>',
  bars: '<path d="M5 27h9v17H5zM19 15h9v29h-9zM33 4h9v40h-9z"/>',
  cloud: '<path d="M14 40a10 10 0 0 1-1-20 13 13 0 0 1 25-2 11 11 0 0 1-2 22z"/>',
};

function block(b) {
  if (typeof b === "string") return `<p>${marks(b)}</p>`;
  if (b.small) return `<p class="small">${marks(b.small)}</p>`;
  return `<table>${b.table.map(([k, v]) => `<tr><td>${marks(k)}</td><td>${marks(v)}</td></tr>`).join("")}</table>`;
}

export function letterHtml(l, { marked = false } = {}) {
  return `<article class="letter${marked ? " marked" : ""}" lang="de" style="--brand:${l.brand.color}">
  <header><div><b>${esc(l.brand.name)}</b><span>${esc(l.brand.sub)}</span></div><svg viewBox="0 0 48 48">${SHAPES[l.brand.shape]}</svg></header>
  <div class="address"><small>${esc(l.sender)}</small>${l.to.map(esc).join("<br>")}</div>
  <dl>${Object.entries(l.info).map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("")}</dl>
  <h1>${esc(l.subject)}</h1>
  ${l.body.map(block).join("\n  ")}
  <p class="closing">${l.closing.filter(Boolean).map(esc).join("<br>")}</p>
  <footer>Musterschreiben, frei erfunden · ${esc(l.sender)}</footer>
</article>`;
}

/** One A4 page is 794 x 1123 CSS pixels. */
export const LETTER_CSS = `
.letter { position: relative; width: 794px; height: 1123px; box-sizing: border-box; padding: 0 76px 0 94px; background: #fffefb; color: #23211d; font: 14.6px/1.5 "Helvetica Neue", Arial, sans-serif; overflow: hidden; }
.letter * { box-sizing: border-box; }
.letter header { display: flex; justify-content: space-between; align-items: center; height: 150px; color: var(--brand); }
.letter header b { display: block; font-size: 31px; line-height: 1.1; letter-spacing: -.02em; }
.letter header span { font-size: 13px; }
.letter header svg { width: 58px; fill: currentColor; }
.letter .address { position: absolute; top: 186px; left: 94px; line-height: 1.4; }
.letter .address small { display: block; font-size: 8.6px; margin-bottom: 9px; color: #6b675f; }
.letter dl { position: absolute; top: 186px; right: 76px; width: 226px; margin: 0; display: grid; grid-template-columns: auto auto; gap: 3px 10px; font-size: 11.5px; }
.letter dt { color: #6b675f; } .letter dd { margin: 0; text-align: right; }
.letter h1 { margin: 226px 0 24px; font: 700 17px/1.35 "Helvetica Neue", Arial, sans-serif; letter-spacing: 0; }
.letter p { margin: 0 0 15px; font: inherit; max-width: none; }
.letter p.small { font-size: 12.2px; margin-top: 26px; }
.letter table { width: 100%; border-collapse: collapse; margin: 4px 0 20px; font: inherit; }
.letter td { padding: 7px 0; border-bottom: 1px solid #dcd8ce; } .letter td:last-child { text-align: right; font-variant-numeric: tabular-nums; }
.letter tr:last-child td { font-weight: 700; border-bottom: 2px solid var(--brand); }
.letter .closing { margin-top: 30px; }
.letter footer { position: absolute; left: 94px; right: 76px; bottom: 40px; padding-top: 10px; border-top: 1px solid #dcd8ce; font-size: 9.5px; color: #6b675f; }
.letter mark { color: inherit; background: linear-gradient(#ffd98a, #ffd98a) no-repeat 0 60% / var(--sweep, 0%) 82%; padding: 1px 3px; margin: 0 -3px; border-radius: 3px; -webkit-box-decoration-break: clone; }
.letter.marked mark { --sweep: 100%; }
`;
