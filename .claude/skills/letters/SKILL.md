---
name: letters
description: Write, check, sign and post letters on paper (DIN 5008, window envelope) to organisations: objections (Widerspruch), cancellations (Kündigung), applications, replies to official letters. Use when the user wants to write, send or post a letter, or asks whether a posted letter has arrived. Read the admin-assistant skill first.
---

# Letters

A letter is a Markdown file (the content, which is the source of truth) plus the PDF made from it. The tools render it in DIN 5008 Form B layout for a window envelope, check it, sign it and post it through emailbrief.de, which prints it and hands it to Deutsche Post.

The ground rules of the `admin-assistant` skill apply. Signing and posting each need the user's clear yes, separately. Posting costs money and can't be undone, so the user always sees the preview and the price first.

## Where letters live

In the matter's folder, one set per letter, named with the letter's date and a short subject:

```
Entities/<Entity>/Matters/<Organisation>/Letters/2026-12-19 Widerspruch Beitragsbescheid.md          source (front matter + text)
Entities/<Entity>/Matters/<Organisation>/Letters/2026-12-19 Widerspruch Beitragsbescheid.pdf         rendered by letter_render
Entities/<Entity>/Matters/<Organisation>/Letters/2026-12-19 Widerspruch Beitragsbescheid-signed.pdf  made by sign_pdf
```

Give the tools the path relative to the assistant folder. With Google Drive for desktop, the files are written into the synced folder and appear in Drive by themselves. Without it they go to `~/.admin-assistant/files/letters/…` (the result says `inSyncedDrive: false`); then put the finished PDF into the matter folder with `drive_upload`.

## Source format

```markdown
---
from: [Vorname Nachname, Straße 1, 10437 Berlin]      # from profile.md
to: [AOK Nordost, Postfach 12 34 56, 14412 Potsdam]  # at most 6 lines; postcode + city last
date: 2026-12-19                                     # YYYY-MM-DD, the day it goes out
subject: Widerspruch gegen den Beitragsbescheid vom 12.12.2026
references:                                          # optional, shown top right
  Versichertennummer: A123456789
  Ihr Zeichen: BB-2026-0815
contact: [Tel. 030 1234567, name@example.org]        # optional
attachments:                                         # optional
  - Kopie des Beitragsbescheids                      # label only (listed under "Anlage")
  - label: Einkommensnachweis 2026
    file: ../2026-11-01 Einkommensnachweis.pdf       # PDF appended to the letter, relative to the letter's folder
# closing: Mit freundlichen Grüßen   (default; "Kind regards" with lang: en)
# signer: Dr. Vorname Nachname       (default: first line of from)
# lang: en                           (labels in English)
# foldMarks: true                    (for printing at home)
---
Sehr geehrte Damen und Herren,

hiermit lege ich Widerspruch gegen Ihren Bescheid vom 12.12.2026 ein.

- Lists with "-", **bold** for the one thing that matters.

Bitte bestätigen Sie mir den Eingang.
```

- The letter is sent **by an entity**: the user personally, or one of their companies. Sender, name and sign-off come from that entity's `profile.md` (for a company: its legal name and address as sender, and the signer's name and role, e.g. "Eugen Martin, Liquidator", from the company profile and the person's profile); references (customer, case and insurance numbers) and the recipient's postal address from the matter's notes or the letter being answered. Never guess an address or a number: ask.
- The body starts with the salutation and ends with the last sentence. Don't write the closing or the name; they are added, with space for the signature between them.
- Write in German to German organisations unless the user says otherwise. Plain, short, factual: what you want, why, by when. Name the letter you are answering (date, reference). For objections and cancellations, state the deadline-relevant facts.
- Don't edit the `post:` block; the tools write it.

## Flow

1. **Write.** Read the entity's `profile.md` and the matter's `notes.md` and `log.md`. Draft the text and show it to the user in the conversation (recipient, subject, text, attachments). Change it until they're happy.
2. **Render.** `letter_render` with `path` and `content` (the full source). It writes the `.md` and the `.pdf`. If it reports errors, fix the source and render again.
3. **Check.** `letter_check` with the path. Show the user the preview picture and mention every warning in plain words. Fix and render again if needed.
4. **Sign** (only if the user wants it signed, and only after their yes). `sign_pdf` with `inputPath` = the PDF, and `page`, `xMm`, `lineYMm`, `widthMm` from `letter_render`'s `signature` (the width is sized so the signature fits between closing and name; use it as given). Before signing any document that is not one of our own rendered letters (a form, a reply slip, a consent), look at the whole page for fields that must be filled too (Ort/Datum, name in print, date, checkboxes, customer number); fill them with `pdf_fill_text` (see the `admin-assistant` skill), or tell the user which ones stay empty, before and after signing. Then `letter_check` the path again (it checks the signed copy) and look at the preview. If the text changes later, render and sign again.
5. **Post** (only after the user's yes to posting this letter). **Preview first, always, in this order; never call `post_letter` with `simulate: false` before steps a to c are done for the PDF that will go out:**
   a. `letter_check` on the final PDF (the signed copy if signed) and show the user the preview picture.
   b. `post_letter` with `simulate: true`: emailbrief.de checks the PDF and returns the price and the address it read from the window. Show both to the user.
   c. Ask "Post this letter now?" and wait for the user's yes. A yes to writing or signing is not a yes to posting.
   d. `post_letter` with `simulate: false`. It posts the signed copy. Black and white unless the user asks for colour. The tool refuses a real post unless this exact PDF passed `letter_check` and a simulation in this session; if the PDF changes (render, sign again), start again at a.
   - If emailbrief.de isn't set up (the tool says so), stop and follow "Setting up emailbrief.de" below. Never ask for the key in the chat and never write it anywhere. Offer the PDF for printing and posting themselves instead.
6. **Follow up.** `letter_status` with the path: a few minutes after posting it should say "accepted", after about a working day "handed to Deutsche Post". Tell the user the expected delivery date if there is one. On an error, tell the user; don't post again without their yes (`postAgain: true`).
7. **Record.** `matter_update`: a `log` line ("Widerspruch gegen Beitragsbescheid per Post (emailbrief.de) verschickt, Letters/2026-12-19 Widerspruch Beitragsbescheid.pdf"), `matter_status: waiting`, `turn: other`, `due` = when to follow up, `next_action`, and remove `question`. If a draft is left waiting for the user's yes, put that into `question` instead.

## Setting up emailbrief.de

Needed once, before the first letter is posted. Check `letterPosting` in `assistant_diagnostics`. Walk the user through it one step at a time; don't improvise other steps, don't create the account for them, and never see the key.

1. **Register** (the user does it, you may open the page): https://www.emailbrief.de, the sign-up form on the home page. Required: first and last name, e-mail, phone, billing address **with a company name (Firma)**, estimated monthly letters, how they found emailbrief.de, and the tick for the terms (AGB) and privacy policy. Someone writing for themselves can enter their own name as the company. The site says new accounts get a free 2 € starting credit ("Gratis 2€ Startguthaben"); the pages don't say whether it covers a letter, so don't promise it. Letters are paid per letter from a balance the user tops up in the account; there are no monthly fees.
2. **Confirm the e-mail.** emailbrief.de sends a mail asking to confirm the address, then the login details for the user area (check spam). If the mail is in the user's Gmail, you may find it with `mail_search` (`from:emailbrief.de`) and tell them to click the link themselves.
3. **Log in** at https://nutzerbereich.emailbrief.de/login. The **username is the account e-mail address**.
4. **API access and key.** Letter posting goes through emailbrief.de's API, which uses the username with an API key as the password (HTTP Basic). emailbrief.de's pages don't say where the key is shown in the user area, and API access may need activating by them: if the user can't find an API key in their account, they ask api@emailbrief.de (06234 94 990 20, Mon–Fri 9–13) to activate the API and issue a key; you may draft that mail for the user to send. The API docs are at https://docs.emailbrief.de.
5. **Save the key, in the user's own Terminal, not in the chat.** Take the command from `letterPosting.saveCredentialsCommand` in `assistant_diagnostics` (it is `sh '<path>/emailbrief-setup.sh'`) and give it to the user as one line to paste into Terminal (works in fish and zsh). It asks for the username and the API key (hidden while typing) and writes `~/.admin-assistant/emailbrief.json` readable only by them. Tell them they can also copy the key straight from emailbrief.de into that prompt. If the command is missing from the diagnostics, the plugin is too old: ask them to update it. Don't type the key yourself, don't ask them to paste it to you, don't read the file.
6. **Test without spending anything.** After the user says it's done, check `assistant_diagnostics` (`letterPosting`: "emailbrief.de set up"). The first real test is a `post_letter` with `simulate: true` on a rendered letter: it sends nothing and costs nothing. If it answers with HTTP 401 or 403, the key or the API activation is wrong (step 4).

## Without posting

The user may want to print the letter, send it as a mail attachment or upload it to a portal. The signed PDF is in the matter folder; for mail, attach it to a draft with `mail_create_draft`.

## Good to know

- A stamped signature image is not a handwritten signature. Where the law requires written form (Schriftform, e.g. terminating a flat lease or an employment contract), say so: the user has to sign by hand and post it themselves.
- emailbrief.de posts letters as ordinary mail (Standardbrief). If proof of delivery matters (deadlines, cancellations), suggest Einschreiben (registered mail) at the post office instead, or keep the `letter_status` result as a record of dispatch.
- emailbrief.de takes PDFs up to 15 MB. Large scanned attachments may need to be smaller.
