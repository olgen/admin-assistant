// A small invented assistant folder, for tests and for showing the graph to others
// without showing anyone's real papers. All names, numbers and amounts are made up.

import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { BuildOptions } from "./build.ts";

const matter = (entity: string, title: string, fields: string, body: string) =>
  `---\ntype: Matter\ntitle: ${title}\nentity: ${entity}\n${fields.trim()}\n---\n\n# ${title}\n\n${body.trim()}\n`;

const NOTES: Record<string, string> = {
  "Entities/Anna Muster/profile.md": "---\ntype: Profile\ntitle: Anna Muster\ndescription: Private person.\n---\n\n# Anna Muster\n\nRuns Muster Ventures UG (haftungsbeschränkt).\n",
  "Entities/Muster Ventures/profile.md":
    "---\ntype: Profile\ntitle: Muster Ventures UG (haftungsbeschränkt)\ndescription: Anna's company.\n---\n\n# Muster Ventures\n\n- Managing director and sole shareholder: Anna Muster\n- Invoices are in `Entities/Muster Ventures/02 Finance/Invoices/`\n",
  "Entities/Anna Muster/Matters/Stadtstrom/notes.md": matter(
    "Anna Muster",
    "Stadtstrom",
    "description: Electricity bill, now with a collector.\nmatter_status: open\nnext_action: Pay 84.20 EUR to Stadtstrom\nturn: user\ndue: 2030-01-10\namount: 84.2\npayment: unpaid\nquestion: Pay now?",
    "Contact: Stadtstrom GmbH. Meter 1ABC0099887766.\n\n## Tasks\n\n- [ ] Compare the meter reading\n- [x] File the reminder\n\n## Status before migration (2029-12-01)\n\n- [ ] Ask for the 2027 bill",
  ),
  "Entities/Anna Muster/Matters/Stadtstrom/log.md": "# Log\n\n## 2029-12-20\n\n- Reminder filed: 2029-12-18 Stadtstrom Mahnung.pdf\n",
  "Entities/Anna Muster/Matters/Netzbetreiber/notes.md": matter("Anna Muster", "Netzbetreiber", "matter_status: waiting\ndue: 2030-02-01\nturn: other", "Meter reading for 1ABC 0099 887766."),
  "Entities/Anna Muster/Matters/Wohnung/notes.md": matter(
    "Anna Muster",
    "Wohnung",
    "description: Rental of the flat.\nmatter_status: open\nnext_action: Answer the rent increase\nturn: assistant\ndeadline: 2030-01-31",
    "Landlord: Beispiel Wohnen GmbH. The company office is rented too, see `Entities/Muster Ventures/Matters/Büro/notes.md`. Old lease: `Entities/Anna Muster/Matters/Altbau/notes.md`.",
  ),
  "Entities/Anna Muster/Matters/Bibliothek/notes.md": matter("Anna Muster", "Bibliothek", "matter_status: info", "Library card."),
  "Entities/Anna Muster/Matters/Zahnarzt/notes.md": matter("Anna Muster", "Zahnarzt", "matter_status: closed\namount: 40\npayment: paid", "Paid."),
  "Entities/Muster Ventures/Matters/Büro/notes.md": matter("Muster Ventures", "Büro", "matter_status: open\nnext_action: Sign the lease\nturn: user\nx-aa-relations:\n  - {type: LANDLORD, to: Beispiel Wohnen GmbH, status: confirmed}", "Office lease with Beispiel Wohnen GmbH."),
  "Entities/Muster Ventures/Matters/Steuer/notes.md": matter("Muster Ventures", "Steuer", "matter_status: open\nnext_action: Hand in the 2028 return\nturn: other\ndue: 2030-03-31", "Tax advisor: Zahlenwerk Steuerberatung GmbH, Tom Beispiel."),
  "Entities/Muster Ventures/Loose idea.md": "# Loose idea\n\nNothing links here.\n",
  "index.md": "# Open\n\n* [Bibliothek](Entities/Anna%20Muster/Matters/Bibliothek/notes.md)\n",
};

const DOCUMENTS = [
  "Entities/Anna Muster/Matters/Stadtstrom/2029-12-18 Stadtstrom Mahnung.pdf",
  "Entities/Anna Muster/Matters/Stadtstrom/2029-11-02 Stadtstrom Rechnung.pdf",
  "Entities/Anna Muster/Matters/Wohnung/2028-05-01 Beispiel Wohnen Mietvertrag.pdf",
  "Entities/Anna Muster/Matters/Scans ohne Notiz/2029-01-01 Brief.pdf",
  "Entities/Muster Ventures/02 Finance/Invoices/2029-06-30 Rechnung 17.pdf",
  "Entities/Muster Ventures/02 Finance/Invoices/2029-07-31 Rechnung 18.pdf",
  "Entities/Muster Ventures/01 Legal/2025-03-01 Gesellschaftsvertrag.pdf",
  "Stray export.csv",
];

const RELATIONS = `parties:
  - {name: Stadtstrom GmbH, kind: Organisation, aliases: [Stadtstrom]}
  - {name: Zahlenwerk Steuerberatung GmbH, kind: Organisation, aliases: [Zahlenwerk], note: true}
relations:
  - {in: Entities/Muster Ventures/profile.md, type: SHAREHOLDER, to: /Entities/Anna%20Muster/profile.md, source: /Entities/Muster%20Ventures/profile.md, quote: "Managing director and sole shareholder: Anna Muster"}
  - {in: Entities/Anna Muster/Matters/Stadtstrom/notes.md, type: COUNTERPARTY, to: Stadtstrom GmbH}
  - {in: Entities/Anna Muster/Matters/Stadtstrom/notes.md, type: COLLECTED_BY, to: Inkasso Nord, quote: now with a collector}
  - {in: Entities/Anna Muster/Matters/Wohnung/notes.md, type: LANDLORD, to: Beispiel Wohnen GmbH, aliases: [Beispiel Wohnen], until: "2029"}
  - {in: Entities/Muster Ventures/profile.md, type: ADVISED_BY, to: /Parties/Zahlenwerk%20Steuerberatung%20GmbH.md}
  - {in: Parties/Zahlenwerk Steuerberatung GmbH.md, type: CONTACT, to: Tom Beispiel, kind: Person}
  - {in: Entities/Anna Muster/Matters/Wohnung/notes.md, type: PART_OF, to: /Entities/Anna%20Muster/Matters/Umzug/notes.md}
`;

/** Write the sample below `dir` (emptied first) and return how to build its index. */
export function writeDemo(dir: string): BuildOptions & { relationsFile: string } {
  const root = join(dir, "Admin Assistant");
  rmSync(root, { recursive: true, force: true });
  const put = (path: string, content: string) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  };
  for (const [path, content] of Object.entries(NOTES)) put(path, content);
  for (const path of DOCUMENTS) put(path, "sample");
  const relationsFile = join(dir, "relations.yaml");
  writeFileSync(relationsFile, RELATIONS);
  const ledger = [
    { id: "demo-1", payee: "Stadtstrom GmbH", amount: 84.2, reference: "4711", matter: "Entities/Anna Muster/Matters/Stadtstrom", status: "open" },
    { id: "demo-2", payee: "Dentist Beispiel", amount: 40, reference: "Z-9", matter: "Entities/Anna Muster/Matters/Zahnarzt", status: "open" },
  ];
  return { root, db: join(dir, "graph.db"), relationsFile, ledger };
}
