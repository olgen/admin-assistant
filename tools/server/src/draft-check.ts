// The app's approval question shows what a tool was called with. So send_mail_draft is
// called with the mail itself, and what is shown there must be what the draft holds:
// this compares the two, and nothing is sent if they differ.

export type ShownMail = { to: string[]; cc?: string[]; bcc?: string[]; subject: string; body: string; attachments?: string[] };
export type HeldMail = { to?: string[]; cc?: string[]; bcc?: string[]; subject?: string; body: string; /** undefined: not known */ attachments?: string[] };

/** Spaces and line breaks don't count (mail programs wrap lines), nor do Gmail's detours in links. */
const plain = (s: string) =>
  s
    .replace(/https:\/\/www\.google\.com\/url\?q=([^\s&>)"]+)(?:&[^\s>)"]*)?/g, (all, url) => {
      try {
        return decodeURIComponent(url);
      } catch {
        return all;
      }
    })
    .normalize("NFC")
    .replace(/\s+/g, " ")
    .trim();

/**
 * The draft's own text, without the mail it answers, which Gmail adds below: lines starting
 * with ">" up to the end, after a line like "On 12 Nov 2026, … wrote:" (`intro`, up to 3 lines).
 */
function ownText(body: string): { own: string[]; intro: string[] } {
  const lines = body.replace(/\r\n?/g, "\n").split("\n");
  let end = lines.length;
  let quoted = false;
  while (end > 0 && (/^>/.test(lines[end - 1]) || !lines[end - 1].trim())) quoted = /^>/.test(lines[--end]) || quoted;
  if (!quoted) return { own: lines, intro: [] };
  let start = end;
  while (start > 0 && end - start < 3 && lines[start - 1].trim()) start--;
  return { own: lines.slice(0, start), intro: lines.slice(start, end) };
}

function sameText(shown: string, body: string): boolean {
  const want = plain(shown);
  const { own, intro } = ownText(body);
  if (plain([...own, ...intro].join("\n")) === want || plain(body) === want) return true;
  // What is left over may only be the line that introduces the quoted mail.
  for (let i = 0; i < intro.length; i++) {
    const rest = plain(intro.slice(i).join(" "));
    if (/\d{4}.*:$/.test(rest) && plain([...own, ...intro.slice(0, i)].join("\n")) === want) return true;
  }
  return false;
}

const address = (s: string) => (/<([^<>]+)>\s*$/.exec(s)?.[1] ?? s).trim().toLowerCase();
const sameSet = (a: string[] = [], b: string[] = [], key: (s: string) => string) =>
  JSON.stringify([...new Set(a.map(key))].sort()) === JSON.stringify([...new Set(b.map(key))].sort());

/** What differs between the mail shown for approval and the draft, in words; empty if nothing. */
export function draftDifferences(shown: ShownMail, held: HeldMail): string[] {
  const out: string[] = [];
  const list = (l?: string[]) => (l?.length ? l.join(", ") : "nobody");
  for (const k of ["to", "cc", "bcc"] as const) if (!sameSet(shown[k], held[k], address)) out.push(`${k}: the draft has ${list(held[k])}`);
  if (plain(shown.subject) !== plain(held.subject ?? "")) out.push(`subject: the draft has "${held.subject ?? ""}"`);
  if (!sameText(shown.body, held.body)) {
    const { own, intro } = ownText(held.body);
    out.push(`body: the draft's text is\n"""\n${[...own, ...intro].join("\n").trim()}\n"""`);
  }
  if (held.attachments && !sameSet(shown.attachments, held.attachments, (s) => s.normalize("NFC")))
    out.push(`attachments: the draft has ${held.attachments.length ? held.attachments.join(", ") : "none"}`);
  return out;
}
