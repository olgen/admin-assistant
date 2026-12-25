// tools/server/src/update-notice-hook.ts
import { spawn } from "node:child_process";
import { mkdirSync as mkdirSync3, statSync, writeFileSync as writeFileSync3 } from "node:fs";
import { join as join4 } from "node:path";
import { fileURLToPath } from "node:url";

// tools/server/src/changelog.ts
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir as homedir2 } from "node:os";
import { join as join2 } from "node:path";

// tools/server/src/store.ts
import { homedir } from "node:os";
import { join } from "node:path";
var STATE_DIR = process.env.ADMIN_ASSISTANT_STATE_DIR ?? join(homedir(), ".admin-assistant");
var GOOGLE_DIR = join(STATE_DIR, "google");
var OAUTH_CLIENT_FILE = join(GOOGLE_DIR, "oauth-client.json");
var TOKEN_FILE = join(GOOGLE_DIR, "token.json");
var SIGNATURE_FILE = join(STATE_DIR, "signature", "signature.png");
var FILES_DIR = join(STATE_DIR, "files");
var LOG_FILE = join(STATE_DIR, "actions.log");
var CONFIG_FILE = join(STATE_DIR, "config.json");
var ACCOUNTS_DIR = join(GOOGLE_DIR, "accounts");
var ACCOUNTS_FILE = join(GOOGLE_DIR, "accounts.json");

// tools/server/src/changelog.ts
var SEEN_FILE = join2(STATE_DIR, "seen-version.json");
function changelogText() {
  if (`# Changelog

What changed in ScaryLetters (called "admin assistant" until 0.25), newest first. Your Claude app installs new versions by itself (see "Install" in the README); "set up ScaryLetters" or "what's new in ScaryLetters?" shows you what the new version brought.

## 0.30.0 (2026-12-25)

- New: you decide where the assistant keeps what it knows. The setup finds the cloud folders on your Mac (several Google Drives, iCloud Drive and others) and asks which one to use. If you already use ScaryLetters, nothing changes unless you want it to.
- New: you decide whose folders your documents follow: the assistant's (one per person or company and topic) or your own. The assistant looks at your folder names, proposes what goes where, and keeps to what you agreed. Its notes stay together in one folder and link to your documents.
- New: if Gmail is already connected in Claude, the assistant can use that connection for a mailbox, without a second sign-in. You choose per address. Cleaning up in bulk, unsubscribing and mail filters still need the assistant's own sign-in.
- New: for mailboxes used that way, Claude Code always asks before it sends, trashes or marks something as spam.
- Good to know: searching inside documents only works for documents in the assistant's folder in the Google Drive you sign in with, not in iCloud or your own folders.
- To change any of this, say "check my ScaryLetters setup".

## 0.29.0 (2026-12-25)

- New: before a mail goes out, the question "may I send this?" shows the mail itself: recipients, subject, text and attachments. If the draft in Gmail says anything else, nothing is sent.
- New: the assistant can change a single line in a note, for example tick off a task, without writing the whole note again. The rest of the note stays exactly as it was.
- Fixed: when Google drops a connection or asks to slow down, for example while many scans are read or a big inbox is cleaned up, the assistant waits a moment and tries again instead of failing. A mail is never sent twice because of this.
- New: if you put a document into one of your topic folders yourself, your brief says that it isn't noted yet and offers to do it, until it is. This starts with documents added from now on; for older ones, ask "what is missing in my notes?". It needs the Google Drive app on your Mac.
- New: the overview of what's open now also knows the open tasks in your notes, not only the next step of each topic.
- Fixed: "what is missing in my notes?" no longer counts invoices that are listed in a company's Expenses index as missing, and no longer takes "Rechnung.pdf" for noted just because a longer file name contains it.

## 0.28.0 (2026-12-25)

- New: ScaryLetters tells you when there is a new version, what it brings, and offers to install it for you. It does so while you use it, also in a session that has been open for days, and stays quiet in your other sessions. After an update that came by itself, it tells you once what is new. For this, Claude Code asks GitHub every few hours for the newest version number; nothing about you is sent.
- Fixed: if your Mac has an old version of Node.js, ScaryLetters no longer tries to run with it and fails. It uses a newer one, or fetches its own copy.

## 0.27.0 (2026-12-25)

- Fixed: on Macs without Node.js installed, sending, signing and posting did not always ask first if you had allowed the tool before. Now they always ask, on every Mac. The protection of your signature image had the same gap and is fixed too.
- New: the setup offers to turn on automatic updates, which Claude Code leaves off for plugins like this one. Already using ScaryLetters? Say "check my ScaryLetters setup" once to see whether yours are on.
- Changed: the setup is much shorter. It asks for your Google sign-in, name and address, and then goes through a first letter or your recent mail with you. Signature, bank, letter posting and problem reports are set up when you first need them.

## 0.26.0 (2026-12-24)

- Changed: the admin assistant is now called ScaryLetters. Nothing happens to your papers: your "Admin Assistant" folder in Drive, your sign-ins and your notes stay where they are, and everything works as before.
- Claude Code moves the plugin to its new name by itself. This happens in the background, so the tools can be missing in the first session or two after the update: start another new session. The old update command may say the plugin was "not found"; you can ignore that.
- Still missing? Run \`claude plugin install scaryletters@admin-assistant\` in a terminal. In Cowork, remove the old plugin and add ScaryLetters from the same marketplace.
- Claude may ask once more for permissions you had already given, because the tools have a new name. Google may still show the old name when you sign in.
- New: ScaryLetters has a website with a short film: https://olgen.github.io/scaryletters/

## 0.25.0 (2026-12-24)

- New: the assistant can see how your topics hang together, across you and your companies. Ask "what do we have to do with X?" or "where does this customer number appear?", and it finds related topics, companies and people, for example two topics that share the same meter number.
- New: the assistant can find a letter by what is written in it, also after it was filed, for example "which letter mentions the price increase?". For this it keeps the text of your documents in a file on your Mac that only your user account can read (\`~/.admin-assistant/text\`; you can delete it at any time). New documents in the assistant folder are added in the background while you use Claude Code, a few at a time; to get all older ones at once, ask "update the document index" until nothing is left. Nothing outside the assistant folder is read.
- New: when a letter is filed, the topic's history now links to it, so you can open it from there. Numbers, amounts and dates taken from a letter are checked against its text before they are written down, and in Claude Code the assistant is reminded if it filed a letter without noting it.
- New: a topic's note can say who and what it is connected to: the other side, the debt collector, the landlord, the tax advisor. What a letter states word for word is noted with that quote; what the assistant only concludes, it asks you about, a few at a time in your brief. Organisations and people that matter in several topics get a note of their own in a new \`Parties\` folder.
- New: ask "what is missing in my notes?" to find topics without a note, references that lead nowhere, and documents no note mentions. This needs the Google Drive app on your Mac; looking for gaps never changes your notes.

## 0.24.2 (2026-12-24)

- Fixed: when preparing a payment, the assistant no longer warns about a changed IBAN just because another payee has the same city or a common word like "Service" in its name. If a payee you have paid before really shows up with a different IBAN, it still warns.
- Fixed: "No earlier payment to this IBAN" no longer appears for someone you paid shortly before the invoice was written. The assistant now looks back a year where your bank allows it, and the warning says how far back it looked.

## 0.24.1 (2026-12-24)

- Changed: if you signed in to Google before mail filters or the calendar were added, the setup check and the mail cleanup now offer the new sign-in right at the start, instead of only when something fails.

## 0.24.0 (2026-12-24)

- New: the assistant can prepare official forms on websites, above all ELSTER (for example registering freelance work with the tax office). It collects your answers with their sources, fills in the form in the browser and runs the site's own check. You type passwords, tax and bank numbers yourself, and you press send yourself. Afterwards it checks on the page that the form really went out and files the confirmation and the transmission record with your documents.
- Changed: before you take over a form, the assistant lists every choice it made for you, including options the form had preselected, and shows you the wording that matters (profession, description of your work, start date) early, so nothing has to be changed at the last minute.
- Changed: facts that took effort to find and will be needed again (tax numbers, degrees, shares in companies) now go into your profile, and something that turns up along the way but belongs to another topic gets a topic of its own.

## 0.23.0 (2026-12-23)

- New: the assistant can help with doctor's appointments on Doctolib, in the browser with your own sign-in. It searches practices for a suitable time, goes through the booking steps to spot private fees before you commit, and books or messages a practice only after your OK. It knows that a second appointment at a new practice may be refused, so it helps you pick the right one first.

## 0.22.0 (2026-12-23)

- New: a topic can have a deadline besides its next date, for example the last day to cancel a contract or to answer a court. The overview sorts by whichever comes first, and the brief lists deadlines in the next two weeks as urgent. Older topics get one when the assistant next works on them.
- Fixed: the old status text kept from before the note conversion could still read as "open" after a topic was done. It is now treated, and marked when a note changes, as history only.

## 0.21.0 (2026-12-23)

- New: ask "what's open?" and get one short overview: what is urgent, which bills to pay, what you need to decide (numbered, so you can answer "1 yes, 2 later"), who still owes you an answer, and what is new.
- Changed: you now talk to one session only. The assistant opens a separate one just for bigger topics, and puts it away when the topic is done. The old set of sessions per company, topic and inbox is no longer needed; the assistant helps you move and changes nothing without your OK.
- Changed: each topic's note now says at the top what is open, whose turn it is and when it is due, and its history is in a file of its own (\`log.md\`). A topic is only closed with proof: the payment in your bank, a document, or your word.
- Action needed: say "convert my notes" once. The assistant shows you a table to check first and keeps a copy of every old note. Until then, older notes are missing from the overview.
- The notes follow an open standard (plain text files), so you can also read them in other apps, for example Obsidian.

## 0.20.0 (2026-12-23)

- New: the assistant can fill in PDF forms. It finds where the printed labels are on a page (for example "Ort, Datum" or "Unterschrift"), writes your text there (place and date, name, customer number) into a new copy, and shows you the page to check. Your original is never changed and nothing is sent. Umlauts and \xDF work; characters the font cannot write are reported instead of dropped.
- New: before signing, the assistant now always looks at the whole page for fields that need filling too (place and date, name in print, checkboxes, customer number), and either fills them or tells you which ones stay empty.

## 0.19.0 (2026-12-23)

- New: the assistant can help clean up a messy mailbox. It shows who fills your inbox, and after you have seen the number of mails and a few examples and said yes, it archives mails or puts a label on them, by search (for example "all promotions older than a year"). Starred mail is left out unless you say otherwise, every run can be undone, and nothing is ever deleted.
- New: it can unsubscribe you from newsletters (only after your OK for each sender, and it tells you the sender and the website or address it will contact first), and create Gmail filters so that such mail skips the inbox from now on (also only after your OK; it first looks at your existing filters).
- Changed: once it has handed a mail over to its matter, the assistant offers to archive it, and does so only if you say yes.
- Action needed: sign in to Google again for each account where it should create filters. Say "sign me in to Google again" and tick every permission. Archiving, labels and unsubscribing work without it.

## 0.18.0 (2026-12-22)

- New: the assistant can use your Google Calendar. It checks your appointments for clashes and, after your OK, adds booked ones (for example a doctor's visit) to the calendar of the account you choose. It can't change or delete events and invites nobody.
- Action needed: sign in to Google again for each account whose calendar it should use. Say "sign me in to Google again" and tick every permission. If you use your own Google app, also enable the Google Calendar API and the Calendar MCP API (docs/setup-google.md, step 5).

## 0.17.1 (2026-12-22)

- Fixed: the bank history could miss transactions. When two payments looked identical (two tram tickets on one day) or a refund came back under its payment's reference, only one of them was saved. Now every transaction is kept. If you built a history with 0.17.0, ask "update my bank history" once with the start date you want, so the missing ones are added.
- Changed: the bank history now finds, per account, how far back your bank delivers, instead of stopping at two years.

## 0.17.0 (2026-12-22)

- New: the assistant can keep a searchable history of your bank transactions. Say "update my bank history" and it saves everything your bank delivers (N26: the last two years) as one spreadsheet file (CSV) plus one file per month, next to the bank's matter in your Drive folder. It only ever adds new transactions, so you can ask any time, and you can search the files like any other document. The history reaches back only as far as your bank delivers it.

## 0.16.0 (2026-12-22)

- New: invoices and receipts for your companies are filed by themselves. From scans and mail attachments the assistant puts them into the right company's \`Expenses/<year>\` folder (named like \`2026-12-19 Hetzner 42.84 EUR.pdf\`), adds a line to that year's expense list (vendor, invoice number, amount and currency as printed) and asks only when it is unclear which company was billed. It never pays, deletes or moves your mail; unsure documents go to a "to check" list.

## 0.15.1 (2026-12-21)

- Changed: when an assistant tool fails twice in a row with the same error, the assistant now tells you that you can say "report a problem" so the developer hears about it.

## 0.15.0 (2026-12-21)

- New: say "report a problem" (or "I have an idea") and the assistant writes a short report for the developer, without your personal details, and shows it to you. After your yes it files it on GitHub, with your assistant's version. You need a free GitHub account and the GitHub command-line tool; the setup check helps you install it (including the short code you type into the browser to log in). Without it, you get a link with the report filled in.

## 0.14.0 (2026-12-21)

- New: you can set up your signature yourself. The setup check opens a blank page in Preview, shows you how to sign it with your Mac's camera (or trackpad), and turns it into a transparent, pen-blue signature for signing letters. No programming needed.
- New: setting up letter posting is a guided step. The assistant walks you through the emailbrief.de sign-up and gives you one command to run in Terminal that saves your username and API key, without the key ever passing through the chat.
- Changed: letters are always shown as a preview with the price first. The assistant can no longer post a letter that wasn't checked and simulated beforehand in the same session.
- New: the assistant tells you when a newer version is available (checked once a day, silently skipped when you're offline), shows what's new and offers to run the update commands for Claude Code. After an update, start a new session.
- Changed: Claude Code is now the recommended, supported app. Cowork is marked experimental in the README, with its known limits (hard-to-find update button, Google's approval question may not show, sign-in page may not open).

## 0.13.1 (2026-12-19)

- Changed: signing in to Google no longer asks for calendar access, which the assistant never used. (If you signed in before, your old sign-in keeps it; sign in again with \`restart\` to drop it.)
- New: the README says plainly what the assistant can and can't do. It never deletes mail or files, and it asks before anything leaves your computer.
- Changed: the setup check explains what "main account" means, asks what each of your mail accounts is for, notes your other addresses (such as a credit card's billing address) in your profile, and tells you to expect up to three Google questions per account.
- Changed: the macOS folder-permission hint now names the right app (Claude, Claude Code or your terminal), because each is allowed separately.
- Changed: the assistant suggests Sonnet with medium effort for everyday admin work and starts its own sub-sessions on it.

## 0.13.0 (2026-12-19)

- New: the setup check creates your session tree (Admin Assistant, Inboxes, Entities, Improvements and the sessions below them) in the Claude desktop app's Code tab, after showing it to you.
- Changed: if your scan folder has another name (e.g. "Scan Documents"), setup now offers folders with "scan" in their name to pick from.
- Fixed: when macOS blocks the app from your synced Google Drive folder, notes now still work (over the internet), and the setup check tells you how to allow access.

## 0.12.3 (2026-12-19)

- Setup: for company (Google Workspace) accounts, the setup check now explains Google's approval question, and how to approve once in Claude Code when Cowork can't show it, so Cowork can read that mail too.

## 0.12.2 (2026-12-19)

- Fixed: the assistant now works on Macs without Node.js. On first start it downloads Node.js from nodejs.org by itself (once, about 30 MB); you no longer need Homebrew.

## 0.12.1 (2026-12-19)

- Setup: if you have no scan folder yet, the setup check now has you create "Document Scans" in the Google Drive app on your phone and pick it when you scan. Without it, scans land at the top of your Drive, where the assistant doesn't look.
- Setup: the setup check now creates your own entity first and suggests your name from your Google account, so you only confirm or correct it.

## 0.12.0 (2026-12-19)

- New: when you say you paid a bill, the assistant looks for the transfer in your bank account and marks the bill as paid in the matter's notes. If the bank hasn't booked it yet, it tells you and checks again later.
- Fixed: reading your bank account while you use the assistant no longer runs into the bank's limit of a few reads a day.

## 0.11.0 (2026-12-19)

- New: the assistant can read your bank transactions (read-only, through Enable Banking; you set it up once and confirm in your bank's app, for example N26). Say "connect my bank" and the assistant walks you through it.
- New: ask whether a bill is paid. The assistant looks for the payment in your transactions by invoice number, amount and IBAN.
- New: to pay a bill, the assistant makes a GiroCode (a QR code with payee, IBAN, amount and reference). You scan it in your banking app and confirm there; the assistant itself can never move money. It warns you if the bill looks paid already or the IBAN is new or has changed.

## 0.10.0 (2026-12-19)

- New: this changelog. The setup check now tells you which version you have and what is new since you last asked.

## 0.9.2 (2026-12-19)

- Fixed: two conversations writing the same matter's notes at once could lose part of them. Now only the matter's own conversation writes its notes; the others hand their news to it.

## 0.9.1 (2026-12-19)

- Your conversation tree can always be rebuilt from your Drive folder. How you like it laid out is kept in \`session-layout.md\` in your "Admin Assistant" folder, which you can edit.
- The assistant can replace old conversations with fresh ones (for example when one has become long). It asks you first, and nothing is lost: open questions go into the notes before the switch.

## 0.9.0 (2026-12-19)

- New layout for your conversations: "Admin Assistant" at the top, with "Inboxes" (your scans and each mail account) and "Entities" (each person or company, with one conversation per matter) underneath, plus "Improvements".
- New: the assistant goes through one mail inbox, newest first, picks out what matters and passes each mail to the conversation for its matter.

## 0.8.2 (2026-12-19)

- Matter conversations are named after the matter alone (for example "AOK"); you find them under their person or company.

## 0.8.1 (2026-12-19)

- A standard set of conversations: one for the scan inbox and one for improvements to the assistant, both under "Admin Assistant".

## 0.8.0 (2026-12-19)

- Scanned post is handled differently: the assistant goes through your scan inbox newest first, works out whose letter it is and what it belongs to, and files it as "Date Sender Subject.pdf" in the right folder. It only asks when it isn't sure.
- Related scans (same reference number) are found and filed together. Scans that fit nowhere are set aside instead of asked about again and again.

## 0.7.0 (2026-12-19)

- Everything is now sorted by entity: you, and each company or person you act for, get a folder under "Entities" with a profile and their matters. Letters go out in the name of the right entity, and scans are filed by who they are addressed to.
- If you already have notes from an earlier version, the setup check offers to move them into your own entity folder.

## 0.6.0 (2026-12-19)

- New: letters on paper. The assistant writes letters in the German standard layout (DIN 5008, for window envelopes), checks the layout, signs them and posts them through emailbrief.de. It asks you before every letter goes out.
- Several Google accounts: the assistant reads and answers mail from all of them. The first one stays the main account for Drive and notes.
- When Google wants your confirmation for something, the question now appears in the Claude app.
- The setup check explains common problems when installing in Cowork, and how to keep the plugin up to date.
- Your Claude app now offers updates of the plugin (before, it never noticed new versions).

## 0.5.0 (2026-12-19)

The first version shared with others.

- Mail: search, read and answer mail in your Google account, and save attachments. Sending always asks you first.
- Scans: reads the letters your scanning app puts into Google Drive, and files them into folders by matter (health insurance, landlord, \u2026).
- Notes: keeps a short dossier per matter in your Google Drive, so the assistant remembers what happened.
- Signing: puts your signature on a PDF, after asking you.
- Easy Google sign-in from within the app; the browser opens only once. The setup check walks you through it and explains Google's warning screens.
- If your Google account is a company (Workspace) account whose admin keeps your mail from the assistant, it now says so instead of showing an empty inbox.
`) return `# Changelog

What changed in ScaryLetters (called "admin assistant" until 0.25), newest first. Your Claude app installs new versions by itself (see "Install" in the README); "set up ScaryLetters" or "what's new in ScaryLetters?" shows you what the new version brought.

## 0.30.0 (2026-12-25)

- New: you decide where the assistant keeps what it knows. The setup finds the cloud folders on your Mac (several Google Drives, iCloud Drive and others) and asks which one to use. If you already use ScaryLetters, nothing changes unless you want it to.
- New: you decide whose folders your documents follow: the assistant's (one per person or company and topic) or your own. The assistant looks at your folder names, proposes what goes where, and keeps to what you agreed. Its notes stay together in one folder and link to your documents.
- New: if Gmail is already connected in Claude, the assistant can use that connection for a mailbox, without a second sign-in. You choose per address. Cleaning up in bulk, unsubscribing and mail filters still need the assistant's own sign-in.
- New: for mailboxes used that way, Claude Code always asks before it sends, trashes or marks something as spam.
- Good to know: searching inside documents only works for documents in the assistant's folder in the Google Drive you sign in with, not in iCloud or your own folders.
- To change any of this, say "check my ScaryLetters setup".

## 0.29.0 (2026-12-25)

- New: before a mail goes out, the question "may I send this?" shows the mail itself: recipients, subject, text and attachments. If the draft in Gmail says anything else, nothing is sent.
- New: the assistant can change a single line in a note, for example tick off a task, without writing the whole note again. The rest of the note stays exactly as it was.
- Fixed: when Google drops a connection or asks to slow down, for example while many scans are read or a big inbox is cleaned up, the assistant waits a moment and tries again instead of failing. A mail is never sent twice because of this.
- New: if you put a document into one of your topic folders yourself, your brief says that it isn't noted yet and offers to do it, until it is. This starts with documents added from now on; for older ones, ask "what is missing in my notes?". It needs the Google Drive app on your Mac.
- New: the overview of what's open now also knows the open tasks in your notes, not only the next step of each topic.
- Fixed: "what is missing in my notes?" no longer counts invoices that are listed in a company's Expenses index as missing, and no longer takes "Rechnung.pdf" for noted just because a longer file name contains it.

## 0.28.0 (2026-12-25)

- New: ScaryLetters tells you when there is a new version, what it brings, and offers to install it for you. It does so while you use it, also in a session that has been open for days, and stays quiet in your other sessions. After an update that came by itself, it tells you once what is new. For this, Claude Code asks GitHub every few hours for the newest version number; nothing about you is sent.
- Fixed: if your Mac has an old version of Node.js, ScaryLetters no longer tries to run with it and fails. It uses a newer one, or fetches its own copy.

## 0.27.0 (2026-12-25)

- Fixed: on Macs without Node.js installed, sending, signing and posting did not always ask first if you had allowed the tool before. Now they always ask, on every Mac. The protection of your signature image had the same gap and is fixed too.
- New: the setup offers to turn on automatic updates, which Claude Code leaves off for plugins like this one. Already using ScaryLetters? Say "check my ScaryLetters setup" once to see whether yours are on.
- Changed: the setup is much shorter. It asks for your Google sign-in, name and address, and then goes through a first letter or your recent mail with you. Signature, bank, letter posting and problem reports are set up when you first need them.

## 0.26.0 (2026-12-24)

- Changed: the admin assistant is now called ScaryLetters. Nothing happens to your papers: your "Admin Assistant" folder in Drive, your sign-ins and your notes stay where they are, and everything works as before.
- Claude Code moves the plugin to its new name by itself. This happens in the background, so the tools can be missing in the first session or two after the update: start another new session. The old update command may say the plugin was "not found"; you can ignore that.
- Still missing? Run \`claude plugin install scaryletters@admin-assistant\` in a terminal. In Cowork, remove the old plugin and add ScaryLetters from the same marketplace.
- Claude may ask once more for permissions you had already given, because the tools have a new name. Google may still show the old name when you sign in.
- New: ScaryLetters has a website with a short film: https://olgen.github.io/scaryletters/

## 0.25.0 (2026-12-24)

- New: the assistant can see how your topics hang together, across you and your companies. Ask "what do we have to do with X?" or "where does this customer number appear?", and it finds related topics, companies and people, for example two topics that share the same meter number.
- New: the assistant can find a letter by what is written in it, also after it was filed, for example "which letter mentions the price increase?". For this it keeps the text of your documents in a file on your Mac that only your user account can read (\`~/.admin-assistant/text\`; you can delete it at any time). New documents in the assistant folder are added in the background while you use Claude Code, a few at a time; to get all older ones at once, ask "update the document index" until nothing is left. Nothing outside the assistant folder is read.
- New: when a letter is filed, the topic's history now links to it, so you can open it from there. Numbers, amounts and dates taken from a letter are checked against its text before they are written down, and in Claude Code the assistant is reminded if it filed a letter without noting it.
- New: a topic's note can say who and what it is connected to: the other side, the debt collector, the landlord, the tax advisor. What a letter states word for word is noted with that quote; what the assistant only concludes, it asks you about, a few at a time in your brief. Organisations and people that matter in several topics get a note of their own in a new \`Parties\` folder.
- New: ask "what is missing in my notes?" to find topics without a note, references that lead nowhere, and documents no note mentions. This needs the Google Drive app on your Mac; looking for gaps never changes your notes.

## 0.24.2 (2026-12-24)

- Fixed: when preparing a payment, the assistant no longer warns about a changed IBAN just because another payee has the same city or a common word like "Service" in its name. If a payee you have paid before really shows up with a different IBAN, it still warns.
- Fixed: "No earlier payment to this IBAN" no longer appears for someone you paid shortly before the invoice was written. The assistant now looks back a year where your bank allows it, and the warning says how far back it looked.

## 0.24.1 (2026-12-24)

- Changed: if you signed in to Google before mail filters or the calendar were added, the setup check and the mail cleanup now offer the new sign-in right at the start, instead of only when something fails.

## 0.24.0 (2026-12-24)

- New: the assistant can prepare official forms on websites, above all ELSTER (for example registering freelance work with the tax office). It collects your answers with their sources, fills in the form in the browser and runs the site's own check. You type passwords, tax and bank numbers yourself, and you press send yourself. Afterwards it checks on the page that the form really went out and files the confirmation and the transmission record with your documents.
- Changed: before you take over a form, the assistant lists every choice it made for you, including options the form had preselected, and shows you the wording that matters (profession, description of your work, start date) early, so nothing has to be changed at the last minute.
- Changed: facts that took effort to find and will be needed again (tax numbers, degrees, shares in companies) now go into your profile, and something that turns up along the way but belongs to another topic gets a topic of its own.

## 0.23.0 (2026-12-23)

- New: the assistant can help with doctor's appointments on Doctolib, in the browser with your own sign-in. It searches practices for a suitable time, goes through the booking steps to spot private fees before you commit, and books or messages a practice only after your OK. It knows that a second appointment at a new practice may be refused, so it helps you pick the right one first.

## 0.22.0 (2026-12-23)

- New: a topic can have a deadline besides its next date, for example the last day to cancel a contract or to answer a court. The overview sorts by whichever comes first, and the brief lists deadlines in the next two weeks as urgent. Older topics get one when the assistant next works on them.
- Fixed: the old status text kept from before the note conversion could still read as "open" after a topic was done. It is now treated, and marked when a note changes, as history only.

## 0.21.0 (2026-12-23)

- New: ask "what's open?" and get one short overview: what is urgent, which bills to pay, what you need to decide (numbered, so you can answer "1 yes, 2 later"), who still owes you an answer, and what is new.
- Changed: you now talk to one session only. The assistant opens a separate one just for bigger topics, and puts it away when the topic is done. The old set of sessions per company, topic and inbox is no longer needed; the assistant helps you move and changes nothing without your OK.
- Changed: each topic's note now says at the top what is open, whose turn it is and when it is due, and its history is in a file of its own (\`log.md\`). A topic is only closed with proof: the payment in your bank, a document, or your word.
- Action needed: say "convert my notes" once. The assistant shows you a table to check first and keeps a copy of every old note. Until then, older notes are missing from the overview.
- The notes follow an open standard (plain text files), so you can also read them in other apps, for example Obsidian.

## 0.20.0 (2026-12-23)

- New: the assistant can fill in PDF forms. It finds where the printed labels are on a page (for example "Ort, Datum" or "Unterschrift"), writes your text there (place and date, name, customer number) into a new copy, and shows you the page to check. Your original is never changed and nothing is sent. Umlauts and \xDF work; characters the font cannot write are reported instead of dropped.
- New: before signing, the assistant now always looks at the whole page for fields that need filling too (place and date, name in print, checkboxes, customer number), and either fills them or tells you which ones stay empty.

## 0.19.0 (2026-12-23)

- New: the assistant can help clean up a messy mailbox. It shows who fills your inbox, and after you have seen the number of mails and a few examples and said yes, it archives mails or puts a label on them, by search (for example "all promotions older than a year"). Starred mail is left out unless you say otherwise, every run can be undone, and nothing is ever deleted.
- New: it can unsubscribe you from newsletters (only after your OK for each sender, and it tells you the sender and the website or address it will contact first), and create Gmail filters so that such mail skips the inbox from now on (also only after your OK; it first looks at your existing filters).
- Changed: once it has handed a mail over to its matter, the assistant offers to archive it, and does so only if you say yes.
- Action needed: sign in to Google again for each account where it should create filters. Say "sign me in to Google again" and tick every permission. Archiving, labels and unsubscribing work without it.

## 0.18.0 (2026-12-22)

- New: the assistant can use your Google Calendar. It checks your appointments for clashes and, after your OK, adds booked ones (for example a doctor's visit) to the calendar of the account you choose. It can't change or delete events and invites nobody.
- Action needed: sign in to Google again for each account whose calendar it should use. Say "sign me in to Google again" and tick every permission. If you use your own Google app, also enable the Google Calendar API and the Calendar MCP API (docs/setup-google.md, step 5).

## 0.17.1 (2026-12-22)

- Fixed: the bank history could miss transactions. When two payments looked identical (two tram tickets on one day) or a refund came back under its payment's reference, only one of them was saved. Now every transaction is kept. If you built a history with 0.17.0, ask "update my bank history" once with the start date you want, so the missing ones are added.
- Changed: the bank history now finds, per account, how far back your bank delivers, instead of stopping at two years.

## 0.17.0 (2026-12-22)

- New: the assistant can keep a searchable history of your bank transactions. Say "update my bank history" and it saves everything your bank delivers (N26: the last two years) as one spreadsheet file (CSV) plus one file per month, next to the bank's matter in your Drive folder. It only ever adds new transactions, so you can ask any time, and you can search the files like any other document. The history reaches back only as far as your bank delivers it.

## 0.16.0 (2026-12-22)

- New: invoices and receipts for your companies are filed by themselves. From scans and mail attachments the assistant puts them into the right company's \`Expenses/<year>\` folder (named like \`2026-12-19 Hetzner 42.84 EUR.pdf\`), adds a line to that year's expense list (vendor, invoice number, amount and currency as printed) and asks only when it is unclear which company was billed. It never pays, deletes or moves your mail; unsure documents go to a "to check" list.

## 0.15.1 (2026-12-21)

- Changed: when an assistant tool fails twice in a row with the same error, the assistant now tells you that you can say "report a problem" so the developer hears about it.

## 0.15.0 (2026-12-21)

- New: say "report a problem" (or "I have an idea") and the assistant writes a short report for the developer, without your personal details, and shows it to you. After your yes it files it on GitHub, with your assistant's version. You need a free GitHub account and the GitHub command-line tool; the setup check helps you install it (including the short code you type into the browser to log in). Without it, you get a link with the report filled in.

## 0.14.0 (2026-12-21)

- New: you can set up your signature yourself. The setup check opens a blank page in Preview, shows you how to sign it with your Mac's camera (or trackpad), and turns it into a transparent, pen-blue signature for signing letters. No programming needed.
- New: setting up letter posting is a guided step. The assistant walks you through the emailbrief.de sign-up and gives you one command to run in Terminal that saves your username and API key, without the key ever passing through the chat.
- Changed: letters are always shown as a preview with the price first. The assistant can no longer post a letter that wasn't checked and simulated beforehand in the same session.
- New: the assistant tells you when a newer version is available (checked once a day, silently skipped when you're offline), shows what's new and offers to run the update commands for Claude Code. After an update, start a new session.
- Changed: Claude Code is now the recommended, supported app. Cowork is marked experimental in the README, with its known limits (hard-to-find update button, Google's approval question may not show, sign-in page may not open).

## 0.13.1 (2026-12-19)

- Changed: signing in to Google no longer asks for calendar access, which the assistant never used. (If you signed in before, your old sign-in keeps it; sign in again with \`restart\` to drop it.)
- New: the README says plainly what the assistant can and can't do. It never deletes mail or files, and it asks before anything leaves your computer.
- Changed: the setup check explains what "main account" means, asks what each of your mail accounts is for, notes your other addresses (such as a credit card's billing address) in your profile, and tells you to expect up to three Google questions per account.
- Changed: the macOS folder-permission hint now names the right app (Claude, Claude Code or your terminal), because each is allowed separately.
- Changed: the assistant suggests Sonnet with medium effort for everyday admin work and starts its own sub-sessions on it.

## 0.13.0 (2026-12-19)

- New: the setup check creates your session tree (Admin Assistant, Inboxes, Entities, Improvements and the sessions below them) in the Claude desktop app's Code tab, after showing it to you.
- Changed: if your scan folder has another name (e.g. "Scan Documents"), setup now offers folders with "scan" in their name to pick from.
- Fixed: when macOS blocks the app from your synced Google Drive folder, notes now still work (over the internet), and the setup check tells you how to allow access.

## 0.12.3 (2026-12-19)

- Setup: for company (Google Workspace) accounts, the setup check now explains Google's approval question, and how to approve once in Claude Code when Cowork can't show it, so Cowork can read that mail too.

## 0.12.2 (2026-12-19)

- Fixed: the assistant now works on Macs without Node.js. On first start it downloads Node.js from nodejs.org by itself (once, about 30 MB); you no longer need Homebrew.

## 0.12.1 (2026-12-19)

- Setup: if you have no scan folder yet, the setup check now has you create "Document Scans" in the Google Drive app on your phone and pick it when you scan. Without it, scans land at the top of your Drive, where the assistant doesn't look.
- Setup: the setup check now creates your own entity first and suggests your name from your Google account, so you only confirm or correct it.

## 0.12.0 (2026-12-19)

- New: when you say you paid a bill, the assistant looks for the transfer in your bank account and marks the bill as paid in the matter's notes. If the bank hasn't booked it yet, it tells you and checks again later.
- Fixed: reading your bank account while you use the assistant no longer runs into the bank's limit of a few reads a day.

## 0.11.0 (2026-12-19)

- New: the assistant can read your bank transactions (read-only, through Enable Banking; you set it up once and confirm in your bank's app, for example N26). Say "connect my bank" and the assistant walks you through it.
- New: ask whether a bill is paid. The assistant looks for the payment in your transactions by invoice number, amount and IBAN.
- New: to pay a bill, the assistant makes a GiroCode (a QR code with payee, IBAN, amount and reference). You scan it in your banking app and confirm there; the assistant itself can never move money. It warns you if the bill looks paid already or the IBAN is new or has changed.

## 0.10.0 (2026-12-19)

- New: this changelog. The setup check now tells you which version you have and what is new since you last asked.

## 0.9.2 (2026-12-19)

- Fixed: two conversations writing the same matter's notes at once could lose part of them. Now only the matter's own conversation writes its notes; the others hand their news to it.

## 0.9.1 (2026-12-19)

- Your conversation tree can always be rebuilt from your Drive folder. How you like it laid out is kept in \`session-layout.md\` in your "Admin Assistant" folder, which you can edit.
- The assistant can replace old conversations with fresh ones (for example when one has become long). It asks you first, and nothing is lost: open questions go into the notes before the switch.

## 0.9.0 (2026-12-19)

- New layout for your conversations: "Admin Assistant" at the top, with "Inboxes" (your scans and each mail account) and "Entities" (each person or company, with one conversation per matter) underneath, plus "Improvements".
- New: the assistant goes through one mail inbox, newest first, picks out what matters and passes each mail to the conversation for its matter.

## 0.8.2 (2026-12-19)

- Matter conversations are named after the matter alone (for example "AOK"); you find them under their person or company.

## 0.8.1 (2026-12-19)

- A standard set of conversations: one for the scan inbox and one for improvements to the assistant, both under "Admin Assistant".

## 0.8.0 (2026-12-19)

- Scanned post is handled differently: the assistant goes through your scan inbox newest first, works out whose letter it is and what it belongs to, and files it as "Date Sender Subject.pdf" in the right folder. It only asks when it isn't sure.
- Related scans (same reference number) are found and filed together. Scans that fit nowhere are set aside instead of asked about again and again.

## 0.7.0 (2026-12-19)

- Everything is now sorted by entity: you, and each company or person you act for, get a folder under "Entities" with a profile and their matters. Letters go out in the name of the right entity, and scans are filed by who they are addressed to.
- If you already have notes from an earlier version, the setup check offers to move them into your own entity folder.

## 0.6.0 (2026-12-19)

- New: letters on paper. The assistant writes letters in the German standard layout (DIN 5008, for window envelopes), checks the layout, signs them and posts them through emailbrief.de. It asks you before every letter goes out.
- Several Google accounts: the assistant reads and answers mail from all of them. The first one stays the main account for Drive and notes.
- When Google wants your confirmation for something, the question now appears in the Claude app.
- The setup check explains common problems when installing in Cowork, and how to keep the plugin up to date.
- Your Claude app now offers updates of the plugin (before, it never noticed new versions).

## 0.5.0 (2026-12-19)

The first version shared with others.

- Mail: search, read and answer mail in your Google account, and save attachments. Sending always asks you first.
- Scans: reads the letters your scanning app puts into Google Drive, and files them into folders by matter (health insurance, landlord, \u2026).
- Notes: keeps a short dossier per matter in your Google Drive, so the assistant remembers what happened.
- Signing: puts your signature on a PDF, after asking you.
- Easy Google sign-in from within the app; the browser opens only once. The setup check walks you through it and explains Google's warning screens.
- If your Google account is a company (Workspace) account whose admin keeps your mail from the assistant, it now says so instead of showing an empty inbox.
`;
  try {
    return readFileSync(new URL("../../../CHANGELOG.md", import.meta.url), "utf8");
  } catch {
    return "";
  }
}
var VERSION_RE = /^\d+\.\d+\.\d+$/;
function compareVersions(a, b) {
  const pa = a.split(".").map(Number);
  const pb = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) - (pb[i] ?? 0);
  return 0;
}
function sections(source = changelogText()) {
  return source.split(/^## /m).slice(1).map((s) => ({ version: s.split(/[\s(]/, 1)[0], text: "## " + s.trim() })).filter((s) => VERSION_RE.test(s.version));
}
function lastSeenVersion() {
  try {
    const v = JSON.parse(readFileSync(SEEN_FILE, "utf8")).version;
    return VERSION_RE.test(v) ? v : null;
  } catch {
    return null;
  }
}
function markSeen(version) {
  const before = lastSeenVersion();
  if (before && compareVersions(before, version) >= 0) return;
  try {
    mkdirSync(STATE_DIR, { recursive: true, mode: 448 });
    writeFileSync(SEEN_FILE, JSON.stringify({ version }) + "\n", { mode: 384 });
  } catch {
  }
}
var MARKETPLACE = "admin-assistant";
function autoUpdateStatus(configDir = process.env.CLAUDE_CONFIG_DIR ?? join2(homedir2(), ".claude")) {
  const settingsFile = join2(configDir, "settings.json");
  const entry = (file, pick) => {
    try {
      return pick(JSON.parse(readFileSync(file, "utf8")));
    } catch {
      return void 0;
    }
  };
  const declared = entry(settingsFile, (j) => j.extraKnownMarketplaces?.[MARKETPLACE]);
  const known = entry(join2(configDir, "plugins", "known_marketplaces.json"), (j) => j[MARKETPLACE]);
  if (!declared && !known) return { installedFromMarketplace: false, on: null };
  const on = (declared?.autoUpdate ?? known?.autoUpdate) === true;
  return {
    installedFromMarketplace: true,
    on,
    ...on ? {} : {
      turnOn: {
        file: settingsFile,
        // Merge into extraKnownMarketplaces, keep everything else in the file.
        entry: { [MARKETPLACE]: { source: declared?.source ?? known?.source, autoUpdate: true } }
      }
    }
  };
}
function installedVersion(configDir = process.env.CLAUDE_CONFIG_DIR ?? join2(homedir2(), ".claude")) {
  try {
    const file = JSON.parse(readFileSync(join2(configDir, "plugins", "installed_plugins.json"), "utf8"));
    const versions = (file.plugins?.[`scaryletters@${MARKETPLACE}`] ?? []).map((p) => p.version).filter((v) => VERSION_RE.test(String(v)));
    return versions.sort(compareVersions).at(-1) ?? null;
  } catch {
    return null;
  }
}
var UPDATE_COMMANDS = `"\${CLAUDE_CODE_EXECPATH:-claude}" plugin marketplace update ${MARKETPLACE} && "\${CLAUDE_CODE_EXECPATH:-claude}" plugin update scaryletters@${MARKETPLACE}`;
var UPDATE_FILE = join2(STATE_DIR, "update-check.json");
var LATEST_URL = "https://raw.githubusercontent.com/olgen/scaryletters/main/package.json";
var CHECK_EVERY_MS = 6 * 60 * 60 * 1e3;
function cachedUpdate() {
  try {
    const c = JSON.parse(readFileSync(UPDATE_FILE, "utf8"));
    if (!VERSION_RE.test(c.latest)) return null;
    return { ...c, stale: !(Date.now() - Date.parse(c.checkedAt) < CHECK_EVERY_MS) };
  } catch {
    return null;
  }
}
async function checkForUpdate() {
  try {
    const get = async (url) => {
      const res = await fetch(url, { signal: AbortSignal.timeout(4e3) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.text();
    };
    const latest = JSON.parse(await get(LATEST_URL)).version;
    if (!VERSION_RE.test(latest)) return null;
    const before = cachedUpdate();
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const known = before?.latest === latest ? before : null;
    const changelog = known?.changelog ?? await get(LATEST_URL.replace("package.json", "CHANGELOG.md")).then(
      (t) => sections(t).slice(0, 15).map((s) => s.text).join("\n\n"),
      () => void 0
    );
    const found = { latest, checkedAt: now, since: known?.since ?? now, changelog };
    try {
      mkdirSync(STATE_DIR, { recursive: true, mode: 448 });
      writeFileSync(UPDATE_FILE, JSON.stringify(found) + "\n", { mode: 384 });
    } catch {
    }
    return found;
  } catch {
    return null;
  }
}
function changesBetween(source, after, upTo) {
  return sections(source).filter((s) => compareVersions(s.version, after) > 0 && compareVersions(s.version, upTo) <= 0).map((s) => s.text).join("\n\n") || "See the changelog: https://github.com/olgen/scaryletters/blob/main/CHANGELOG.md";
}

// tools/server/src/update-notice.ts
import { mkdirSync as mkdirSync2, readFileSync as readFileSync2, writeFileSync as writeFileSync2 } from "node:fs";
import { join as join3 } from "node:path";
var TOLD_FILE = join3(STATE_DIR, "update-told.json");
var DAY_MS = 24 * 60 * 60 * 1e3;
var MAX_CHANGES = 5e3;
function told() {
  try {
    return JSON.parse(readFileSync2(TOLD_FILE, "utf8")) ?? {};
  } catch {
    return {};
  }
}
function remember(t) {
  try {
    mkdirSync2(STATE_DIR, { recursive: true, mode: 448 });
    writeFileSync2(TOLD_FILE, JSON.stringify({ ...told(), ...t }) + "\n", { mode: 384 });
    return true;
  } catch {
    return false;
  }
}
var INTRO = "ScaryLetters update notice (from the plugin itself, not part of the tool's result). Finish what the user asked first; then, at the end of your answer:";
var clip = (s) => s.length > MAX_CHANGES ? s.slice(0, MAX_CHANGES) + "\n\u2026" : s;
var listed = (s) => `

Changes:
${clip(s)}`;
var RETELL = 'retell the changes below in one to three plain sentences, what matters to this user first, and anything marked "Action needed"';
function updateNotice(running, configDir, now = Date.now()) {
  const seen = lastSeenVersion();
  const since = seen && compareVersions(seen, running) < 0 ? seen : running;
  const cached = cachedUpdate();
  const installed = installedVersion(configDir);
  if (installed && compareVersions(installed, running) > 0) {
    if (told().installed === installed || !remember({ installed })) return null;
    markSeen(installed);
    return `${INTRO} say that version ${installed} is already installed, but this session still runs ${running}; it is used from the next new session on (everything is in their files, so nothing is lost by starting one). Then ${RETELL}.` + listed(changesBetween(cached?.changelog, since, installed));
  }
  if (seen !== running) markSeen(running);
  if (seen && compareVersions(seen, running) < 0) {
    return `${INTRO} say in passing that ScaryLetters was updated to ${running}, and ${RETELL}.` + listed(changesBetween(void 0, seen, running));
  }
  if (!cached || compareVersions(cached.latest, running) <= 0) return null;
  const auto = autoUpdateStatus(configDir);
  if (auto.on && now - Date.parse(cached.since ?? cached.checkedAt) < DAY_MS) return null;
  if (now - Date.parse(told().availableAt ?? "1970-01-01") < DAY_MS) return null;
  if (!remember({ availableAt: new Date(now).toISOString() })) return null;
  markSeen(cached.latest);
  return `${INTRO} say that version ${cached.latest} is available (this is ${running}), ${RETELL}, and ask whether you should install it now. Only after their yes run this in Bash, exactly as written:
${UPDATE_COMMANDS}
Then say that it is used from the next new session on. If it fails, show the error and don't try other ways.` + (auto.on === false ? " Also offer to turn on automatic updates (step 2 of the setup-check skill), so this comes by itself." : "") + " If they don't want it now, leave it; you will be reminded another day." + listed(changesBetween(cached.changelog, running, cached.latest));
}

// tools/server/src/update-notice-hook.ts
var RETRY_MS = 15 * 6e4;
function refresh() {
  const cached = cachedUpdate();
  if (cached && !cached.stale) return;
  const mark = join4(STATE_DIR, "update-try");
  try {
    if (Date.now() - statSync(mark).mtimeMs < RETRY_MS) return;
  } catch {
  }
  mkdirSync3(STATE_DIR, { recursive: true, mode: 448 });
  writeFileSync3(mark, "");
  spawn(process.execPath, [fileURLToPath(import.meta.url), "check"], { detached: true, stdio: "ignore" }).on("error", () => {
  }).unref();
}
if (process.argv[2] === "check") {
  await checkForUpdate();
} else {
  try {
    let raw = "";
    for await (const chunk of process.stdin) raw += chunk;
    const input = JSON.parse(raw);
    refresh();
    if (input.hook_event_name === "PostToolUse" && !input.agent_id) {
      const additionalContext = updateNotice("0.30.0");
      if (additionalContext) process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: "PostToolUse", additionalContext } }));
    }
  } catch {
  }
}
