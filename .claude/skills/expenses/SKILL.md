---
name: expenses
description: File invoices and receipts a company paid or must pay (from mail attachments or scans) into the company's Expenses folder by year, with a one-line record in that year's index. Use whenever a scan or mail is an invoice, receipt, Rechnung, Quittung or subscription charge for a company, or when the user asks for a company's expenses ("what did Thunder Labs spend in 2026?", "file my receipts").
---

# Expenses

Goal: every invoice and receipt addressed to a company lands in `Expenses/<year>/` of that company, named consistently, with one row in the year's index. Read the `scaryletters` skill first. This skill **files and records**. It never pays, never deletes, never moves mail.

## Where

```
Entities/<Company>/<finance folder>/Expenses/<year>/YYYY-MM-DD <Vendor> <amount> <CUR>.pdf
Entities/<Company>/<finance folder>/Expenses/<year>/index.md
Entities/<Company>/<finance folder>/Expenses/to-check.md
```

- **The user's own folders:** if `filing.md` names a folder for this company's invoices, the PDFs go there (`Documents/…`, named as it says), and the `File` column of the index holds that full path. The index and `to-check.md` stay where they are described here.
- `<finance folder>` is the company's existing `02 Finance` or `02 Bookkeeping & Annual accounts` (`notes_list` the entity folder). If there is none, create `02 Finance`.
- `<year>` is the invoice date's year. The date in the name is the invoice date (not the mail date). `<amount>` is the gross total as printed, with a dot decimal (`42.84`), `<CUR>` the printed currency (EUR, AUD, AED, USD). If the name exists, add the invoice number.
- Incoming documents only. The company's own invoices to customers stay in `Outgoing Invoices`.
- Private receipts of a person (entity type person) are not company expenses: leave them with their matter unless the user says otherwise.

## Is it an expense?

Yes: a document that charges for goods or services bought (invoice, Rechnung, receipt, Quittung, Bewirtungsbeleg, subscription or renewal, tax invoice, order confirmation with amount paid). No, it stays a matter document: contribution notices (AOK), tax assessments, fines, letters from authorities, bank statements, contracts without a charge. If it could be both, put it in `to-check.md`.

## Which company

1. The billed-to name or address on the document decides. The mail account or card is only a hint.
2. Vendor rules: `Entities/<Company>/profile.md` has a section `## Expenses` with lines `- <Vendor>: billed to this company`. Read the profiles of all companies; a vendor listed in one is billed there.
3. Clear (one company named or a vendor rule matches): file without asking.
4. Unclear or two companies plausible: ask the user once, with your suggestion. When they answer, add a line to that company's `profile.md` under `## Expenses` ("<Vendor>: billed to this company") so it's never asked again.

## Reading

Use the `scan-reader` worker (Haiku). For an expense it fills `expense: yes` and the fields `vendor`, `invoice number`, `amount`, `currency`, `vat` (as printed). A mail attachment is read with the same worker once it is in Drive; for a mail PDF you read yourself, use the same fields. Record what the document says. Don't convert currencies and don't compute VAT: copy "VAT 19%: 6.84 EUR" or "reverse charge" only if printed, else leave it empty.

## Filing

- **From a scan:** `drive_file` into the `Expenses/<year>` folder with the new name (as in the `scan-inbox` skill).
- **From a mail attachment:** `mail_save_attachments` (pass `account`; for an account read through Claude's connector its `download_gmail_attachment`), then put the PDF into `Expenses/<year>` under the new name with `drive_upload` (the mail stays untouched). Check the attachment really is the invoice (not a logo or terms).
- **Receipt only in the mail body (no PDF):** don't file anything. Add a line to `to-check.md` with account, thread id, date, vendor, amount. Say so in the report.
- The same invoice may arrive as mail and scan: before filing look at the index for the same vendor, invoice number and amount; if it is there, don't file it twice, mention the duplicate.

## Index

`Expenses/<year>/index.md`, one markdown table, newest last:

```
| Date | Vendor | Invoice no. | Amount | Currency | VAT (as printed) | File | Source | Status |
```

`Source` is `scan` or `mail <account>`. `Status` is `unpaid` / `paid` / `unknown` (from `bill_status` only if asked; otherwise `unknown`). Read the file right before writing it back (`notes_write` replaces the whole file). This table is kept by hand; it is not the generated overview. `to-check.md` is a list: `- <date> | <vendor> | <amount> | <source/thread id> | <what is unclear>`.

## Report

Say per run: how many filed into which company and year (vendor, amount, currency), duplicates, what is in `to-check.md`, questions about the company. An invoice the user still has to pay (not collected or paid by card) also goes into a matter so it shows up as open: `matter_update` on `Entities/<Company>/Matters/<Vendor>` with `amount`, `payment: unpaid`, `due`, `next_action`, `turn: user` and a `log` line. A question only the user can answer goes into that matter's `question`. Paying stays in the `scaryletters` skill (the user decides). Never delete, archive or reply to the mail.
