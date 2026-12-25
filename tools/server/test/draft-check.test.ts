import assert from "node:assert/strict";
import { test } from "node:test";
import { draftDifferences } from "../src/draft-check.ts";

const mail = { to: ["service@stadtwerke.example"], subject: "Zählerstand", body: "Guten Tag,\n\nder Zählerstand ist 4711.\n\nAnna Muster" };
const quoted = "> Bitte nennen Sie uns den Stand.\n>\n> Ihre Stadtwerke\n";

test("the same mail passes, also wrapped, answered and with Gmail's links", () => {
  assert.deepEqual(draftDifferences(mail, mail), []);
  assert.deepEqual(draftDifferences({ ...mail, to: ["Stadtwerke <Service@Stadtwerke.example>"] }, { ...mail, body: mail.body.replace("Zählerstand ist", "Zählerstand\r\nist") + "\n" }), []);
  assert.deepEqual(draftDifferences(mail, { ...mail, body: `${mail.body}\n\nOn Tue, Nov 12, 2026 05:11 PM, "Stadtwerke" <service@stadtwerke.example>\nwrote:\n\n${quoted}` }), []);
  assert.deepEqual(draftDifferences(mail, { ...mail, body: `${mail.body}\nAm 12.11.2026 schrieb Stadtwerke:\n${quoted}` }), []);
  const link = { ...mail, body: "Siehe (https://a.example/x?b=1) bitte." };
  assert.deepEqual(draftDifferences(link, { ...link, body: "Siehe (https://www.google.com/url?q=https://a.example/x?b%3D1&source=gmail&ust=1&usg=x) bitte." }), []);
});

test("anything the user wasn't shown stops it", () => {
  const diff = (shown: object, held: object) => draftDifferences({ ...mail, ...shown }, { ...mail, ...held }).map((d) => d.split(":")[0]);
  assert.deepEqual(diff({}, { body: mail.body + "\n\nOder gar nicht 😅" }), ["body"]);
  assert.deepEqual(diff({}, { body: `${mail.body}\nPS: 2026 kündige ich.\n\n${quoted}` }), ["body"]);
  assert.deepEqual(diff({}, { body: `${mail.body}\n\nAm 12.11.2026 schrieb Stadtwerke:\n${quoted}\nUnd noch etwas.` }), ["body"]);
  assert.deepEqual(diff({ body: "Guten Tag," }, {}), ["body"]);
  assert.deepEqual(diff({}, { to: ["other@example.org"], bcc: ["x@example.org"], subject: "Kündigung" }), ["to", "bcc", "subject"]);
  assert.deepEqual(diff({}, { attachments: ["Rechnung.pdf"] }), ["attachments"]);
  assert.deepEqual(diff({ attachments: ["Rechnung.pdf"] }, { attachments: ["Rechnung.pdf"] }), []);
  assert.match(draftDifferences(mail, { ...mail, body: "Anderer Text" })[0], /Anderer Text/);
});
