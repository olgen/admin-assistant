// Recording a filed document in its matter (docs/design-indexing.md, section 4, steps 5 and 6):
// links for the log, and checks of what a model says it read. Pure text handling.

import { nfc, squash } from "../../graph/extract.ts";

/** Letters and digits in a row, whatever the text recognition did to spaces, lines and punctuation. */
const flat = (s: string) => squash(nfc(s).normalize("NFKD")).replace(/\n/g, "");

export const MIN_QUOTE = 6;
export const quoteLongEnough = (quote: string) => flat(quote).length >= MIN_QUOTE;

/** Does the document say this? Spacing, line breaks and punctuation don't matter, letters and digits do. */
export const quoteIn = (text: string, quote: string) => flat(text).includes(flat(quote));

/** Is this amount printed in the text (1234.5 as "1.234,50", "1234.50", "1 234,50"; whole amounts also without cents)? */
export function amountIn(text: string, amount: number): boolean {
  const [whole, cents] = Math.abs(amount).toFixed(2).split(".");
  const grouped = whole.replace(/\B(?=(\d{3})+$)/g, "[.,'’\\s]?");
  return new RegExp(`(?<![\\d]|\\d[.,])${grouped}(?:[.,]\\s?${cents}${cents === "00" ? "|(?:[.,]\\s?[-–])|(?![.,]?\\d)" : ""})(?!\\d)`).test(text);
}

export type LinkedDocument = { name: string; link: string };

/** The log text with a link to every document: in place of its name if the text has it, else at the end. */
export function withLinks(log: string, documents: LinkedDocument[]): string {
  let text = nfc(log).trim();
  const rest: string[] = [];
  for (const d of documents) {
    const target = d.link.slice(d.link.lastIndexOf("]("));
    if (text.includes(target)) continue; // linked already
    const name = nfc(d.name);
    const at = text.indexOf(name);
    if (at >= 0 && text[at - 1] !== "[" && text[at - 1] !== "/") {
      const ticks = text[at - 1] === "`" && text[at + name.length] === "`" ? 1 : 0;
      text = text.slice(0, at - ticks) + d.link + text.slice(at + name.length + ticks);
    } else rest.push(d.link);
  }
  if (!rest.length) return text;
  return text ? `${text.replace(/[.\s]*$/, "")}: ${rest.join(", ")}` : `Filed ${rest.join(", ")}`;
}
