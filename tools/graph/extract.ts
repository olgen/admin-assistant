// Reading structure out of note texts: todos, references, names, shared numbers.
// Pure text handling, no files and no database.

export const nfc = (s: string) => s.normalize("NFC");
const plain = (s: string) => s.replace(/\*\*|`/g, "").replace(/\s+/g, " ").trim();
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Headings under which the text is kept as history only (see matters.ts, markOldStatus). */
const OLD_SECTION = /^## Status before migration/;

/** The note's lines, each with whether it stands in a history-only section. */
function lines(body: string): { text: string; old: boolean }[] {
  let old = false;
  return body.split(/\r?\n/).map((text) => {
    if (/^#{1,2} /.test(text)) old = OLD_SECTION.test(text);
    return { text, old };
  });
}

export type Checkbox = { text: string; done: boolean; old: boolean };

/** "- [ ] …" lines. Those in a history-only section are marked, so they never count as open. */
export function checkboxes(body: string): Checkbox[] {
  return lines(body).flatMap(({ text, old }) => {
    const m = /^\s*[-*] \[([ xX])\]\s+(.*)$/.exec(text);
    return m ? [{ text: plain(m[2]), done: m[1] !== " ", old }] : [];
  });
}

/** Targets of Markdown links and paths in backticks; web addresses left out. */
export function pathReferences(text: string): { target: string; link: boolean }[] {
  const out: { target: string; link: boolean }[] = [];
  for (const m of text.matchAll(/\]\(<?([^)>\s]+)>?\)/g)) {
    if (/^[a-z][a-z0-9+.-]*:|^#/i.test(m[1])) continue;
    let target = m[1].replace(/#.*$/, "");
    try {
      target = decodeURIComponent(target);
    } catch {
      // keep it as written
    }
    out.push({ target: nfc(target), link: true });
  }
  for (const m of text.matchAll(/`([^`\n]+)`/g)) {
    const t = m[1].trim();
    if (/[<>*{}…]/.test(t)) continue; // a pattern, not a path
    if (!/^[~$]|^\/|:\/\//.test(t) && (t.includes("/") || /\.[a-z]{2,5}$/i.test(t))) out.push({ target: nfc(t), link: false });
  }
  return out;
}

/** A test for "this name occurs as whole words" (case matters: DHL or K7 can be names). */
export function nameTest(names: string[]): (text: string) => string | undefined {
  const list = [...new Set(names.map(nfc).filter((n) => n.trim().length > 1))].sort((a, b) => b.length - a.length);
  if (!list.length) return () => undefined;
  const re = new RegExp(`(?<![\\p{L}\\p{N}])(?:${list.map(escape).join("|")})(?![\\p{L}\\p{N}])`, "u");
  return (text) => re.exec(text)?.[0];
}

/** The line around the first place a name occurs, as evidence. */
export function lineWith(text: string, needle: string): string {
  const at = text.indexOf(needle);
  if (at < 0) return "";
  const from = text.lastIndexOf("\n", at) + 1;
  const to = text.indexOf("\n", at);
  const line = text.slice(from, to < 0 ? undefined : to);
  const cut = Math.max(0, at - from - 90);
  return plain((cut ? "…" : "") + line.slice(cut, cut + 240) + (line.length > cut + 240 ? "…" : ""));
}

const LEGAL_FORM =
  /(?<![\p{L}\p{N}])((?:\p{Lu}[\p{L}\p{N}.&-]* ){1,3}(?:gemeinnützige )?(?:GmbH & Co\. (?:KG|OHG)|gGmbH|GmbH|KGaA|AG|UG|SE|KG|OHG|eG|e\.V\.))(?![\p{L}\p{N}])/gu;

/** Company names recognisable by their legal form. */
export function companyNames(text: string): string[] {
  return [...new Set([...text.matchAll(LEGAL_FORM)].map((m) => m[1].replace(/\s+/g, " ")))].filter((n) => !/^(Inkasso|Versicherung) \S+$/.test(n));
}

/** Letters and digits only, upper case: "1ABC 0099 887766" and "1ABC0099887766" become the same. */
export const squash = (s: string) => s.toUpperCase().replace(/[^A-Z0-9\n]/g, "");

/**
 * Customer, contract, meter and account numbers that occur in several texts.
 * A number that is in more than `max` texts says nothing about a relation (the user's own account).
 */
export function sharedNumbers(texts: Map<string, string>, max = 4): { number: string; ids: string[] }[] {
  const candidates = new Set<string>();
  for (const raw of texts.values()) {
    const text = raw.replace(/[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}/gi, " ").replace(/\d{4}-\d{2}-\d{2}(?:-[0-9a-f]{4}\b)?/g, " ");
    for (const m of text.matchAll(/(?<![\p{L}\p{N}])(?:DE\d{2}(?: ?\d{4}){4} ?\d{2}|[A-Z0-9][A-Z0-9./-]{7,}[A-Z0-9]|\d{3}(?: \d{3}){2,4})(?![\p{L}\p{N}])/gu)) {
      const n = squash(m[0]);
      const digits = n.replace(/\D/g, "").length;
      // no phone numbers (leading 0), no plain words
      if (n.length >= 9 && digits >= 7 && !/^0/.test(n) && !/^49\d/.test(n)) candidates.add(n);
    }
  }
  const squashed = [...texts].map(([id, t]) => [id, squash(t)] as const);
  const found = [...candidates].flatMap((number) => {
    const at = new RegExp(`(?<!\\d)${number}(?!\\d)`);
    const ids = squashed.filter(([, t]) => at.test(t)).map(([id]) => id);
    return ids.length > 1 && ids.length <= max ? [{ number, ids }] : [];
  });
  // Drop a number that is only a part of a longer one found in the same texts.
  return found.filter((f) => !found.some((g) => g !== f && g.number.includes(f.number) && f.ids.every((i) => g.ids.includes(i))));
}

/** "2029-12-18 Stadtstrom 1. Mahnung.pdf" → its date and title. */
export function documentName(name: string): { date?: string; title: string; ext: string } {
  const dot = name.lastIndexOf(".");
  const ext = dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
  const stem = dot > 0 ? name.slice(0, dot) : name;
  const m = /^(\d{4}-\d{2}-\d{2})[ _-]+(.+)$/.exec(stem);
  return { date: m?.[1], title: m?.[2] ?? stem, ext };
}
