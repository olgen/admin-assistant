// The incoming letters of the demo folder. Every sender, name and number is invented.
// `path` is where the assistant files the scan; `mark` texts get a highlighter stroke
// in the variants that show what the assistant takes from a letter.

const anna = ["Anna Muster", "Musterweg 1", "12345 Musterstadt"];
const ventures = ["Muster Ventures UG", "Frau Anna Muster", "Musterweg 9", "12345 Musterstadt"];

// The payment code for the Stadtstrom reminder. The check digits are right, but there is
// no bank with the code 0000 0000: a banking app refuses the transfer.
export const payment = { name: "Stadtstrom GmbH", iban: "DE21000000000000471108", amount: 84.2, reference: "Kundennummer 4711-0815" };

export const letters = [
  {
    id: "kasse-nord",
    path: "Entities/Anna Muster/Matters/Kasse Nord/2027-01-12 Kasse Nord Beitragsbescheid.pdf",
    brand: { name: "Kasse Nord", sub: "Ihre Krankenversicherung", color: "#1d6a5b", shape: "wave" },
    sender: "Kasse Nord · Postfach 10 00 00 · 12340 Musterstadt",
    to: anna,
    info: { "Unser Zeichen": "BB-2027-0815", "Versichertennummer": "M000 123 456", Datum: "12.01.2027" },
    subject: "Bescheid über Ihre Beiträge ab dem 1. Januar 2027",
    body: [
      "Sehr geehrte Frau Muster,",
      "wir haben Ihre Beiträge zur Kranken- und Pflegeversicherung neu berechnet. Grundlage sind [[beitragspflichtige Einnahmen von 2.400,00 EUR]] im Monat.",
      { table: [["Krankenversicherung", "386,40 EUR"], ["Pflegeversicherung", "98,40 EUR"], ["[[Ihr Beitrag im Monat]]", "[[484,80 EUR]]"]] },
      "Bitte zahlen Sie den Beitrag jeweils bis zum 15. des Folgemonats.",
      { small: "Rechtsbehelfsbelehrung: Gegen diesen Bescheid können Sie [[innerhalb eines Monats nach Bekanntgabe Widerspruch]] einlegen. Der Widerspruch ist schriftlich bei der Kasse Nord einzureichen." },
    ],
    closing: ["Mit freundlichen Grüßen", "Ihre Kasse Nord"],
  },
  {
    id: "stadtstrom",
    path: "Entities/Anna Muster/Matters/Stadtstrom/2027-01-08 Stadtstrom Mahnung.pdf",
    brand: { name: "stadtstrom", sub: "Energie für Musterstadt", color: "#b3261e", shape: "bolt" },
    sender: "Stadtstrom GmbH · Am Umspannwerk 2 · 12345 Musterstadt",
    to: anna,
    info: { Kundennummer: "4711-0815", Zähler: "1ABC0099887766", Datum: "08.01.2027" },
    subject: "1. Mahnung zur Schlussrechnung 2026",
    body: [
      "Sehr geehrte Frau Muster,",
      "zu unserer Rechnung vom 10.12.2026 konnten wir noch keinen Zahlungseingang feststellen.",
      { table: [["Rechnungsbetrag", "81,70 EUR"], ["Mahngebühr", "2,50 EUR"], ["[[Offener Betrag]]", "[[84,20 EUR]]"]] },
      "Bitte überweisen Sie den offenen Betrag [[bis zum 20.01.2027]]. Hat sich Ihre Zahlung mit diesem Schreiben überschnitten, betrachten Sie es bitte als gegenstandslos.",
    ],
    closing: ["Freundliche Grüße", "Ihr Stadtstrom Kundenservice"],
  },
  {
    id: "beispiel-wohnen",
    path: "Entities/Anna Muster/Matters/Wohnung/2027-01-11 Beispiel Wohnen Mieterhöhung.pdf",
    brand: { name: "Beispiel Wohnen", sub: "Hausverwaltung", color: "#2f4b7c", shape: "house" },
    sender: "Beispiel Wohnen GmbH · Hausallee 5 · 12345 Musterstadt",
    to: anna,
    info: { Mietvertrag: "MV 2023-17", Wohnung: "3. OG links", Datum: "11.01.2027" },
    subject: "Erhöhung Ihrer Miete zum 1. April 2027",
    body: [
      "Sehr geehrte Frau Muster,",
      "die Miete für Ihre Wohnung ist seit drei Jahren unverändert. Wir bitten Sie, einer Anpassung an die ortsübliche Vergleichsmiete zuzustimmen.",
      { table: [["Bisherige Nettokaltmiete", "640,00 EUR"], ["[[Neue Nettokaltmiete]]", "[[684,00 EUR]]"]] },
      "Bitte senden Sie uns Ihre Zustimmung [[bis zum 31.03.2027]] unterschrieben zurück.",
    ],
    closing: ["Mit freundlichen Grüßen", "Beispiel Wohnen GmbH"],
  },
  {
    id: "zahlenwerk",
    path: "Entities/Muster Ventures/Matters/Steuer 2026/2027-01-05 Zahlenwerk Unterlagen 2026.pdf",
    brand: { name: "Zahlenwerk", sub: "Steuerberatung GmbH", color: "#7a4a8c", shape: "bars" },
    sender: "Zahlenwerk Steuerberatung GmbH · Rechenweg 7 · 12345 Musterstadt",
    to: ventures,
    info: { Mandant: "20417", Ansprechpartner: "Tom Beispiel", Datum: "05.01.2027" },
    subject: "Unterlagen für den Jahresabschluss 2026",
    body: [
      "Sehr geehrte Frau Muster,",
      "für den Jahresabschluss 2026 benötigen wir [[bis zum 28.02.2027]] alle Belege des vergangenen Jahres, insbesondere die Eingangsrechnungen für Dezember.",
      "Am einfachsten ist es für uns, wenn Sie die Belege nach Monaten sortiert als PDF schicken.",
    ],
    closing: ["Mit freundlichen Grüßen", "Tom Beispiel"],
  },
  {
    id: "wolkenhost",
    path: "Entities/Muster Ventures/Expenses/2026/2026-12-31 Wolkenhost 42.84 EUR.pdf",
    brand: { name: "wolkenhost", sub: "Server & Domains", color: "#0b6fa4", shape: "cloud" },
    sender: "Wolkenhost GmbH · Serverstraße 8 · 54321 Beispielhausen",
    to: ventures,
    info: { Rechnungsnummer: "WH-26-1207", Zeitraum: "Dezember 2026", Datum: "31.12.2026" },
    subject: "Rechnung WH-26-1207",
    body: [
      "Vielen Dank für Ihren Auftrag. Wir berechnen Ihnen:",
      { table: [["Webserver M, 1 Monat", "36,00 EUR"], ["Umsatzsteuer 19 %", "6,84 EUR"], ["[[Gesamtbetrag]]", "[[42,84 EUR]]"]] },
      "Der Betrag wird in den nächsten Tagen von Ihrem Konto abgebucht.",
    ],
    closing: ["Ihr Wolkenhost-Team", ""],
  },
];

/** The assistant's own letter in the demo folder; rendered with the real letter tool. */
export const reply = {
  id: "widerspruch",
  source: "Entities/Anna Muster/Matters/Kasse Nord/Letters/2027-01-14 Widerspruch Beitragsbescheid.md",
};
