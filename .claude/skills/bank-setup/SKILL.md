---
name: bank-setup
description: Connect the user's bank account (N26, Revolut or another European bank) to the admin assistant so it can read transactions and check whether bills are paid, renew the bank's consent, or fix the bank connection. Read-only; the assistant never pays. Use when the user says "connect my bank", "set up banking", when bank_* or bill_status report that no account is connected or the consent expired, or from the setup-check skill. Read the admin-assistant skill first.
---

# Connecting a bank account

The assistant reads bank transactions through **Enable Banking** (enablebanking.com), a provider licensed under PSD2 to read accounts. Its free "restricted mode" is meant for a private person's own accounts: the user creates an "application" in Enable Banking's control panel and links their own accounts to it. The assistant gets read access only. It can never move money: bills are paid with a GiroCode the user scans in the banking app (`payment_prepare`).

Explain this in two or three plain sentences before starting. Mention that the user creates the Enable Banking account and the application themselves in their own browser: never sign up, type, or click in their place, and never ask for their bank password (the bank asks for it on its own pages).

Check the current state first: `bank_accounts` (or `bank` in `assistant_diagnostics`). If `configured` is true and accounts are listed with `daysLeft` > 0, it is already set up; to renew or add a bank, go to step 5.

## Steps

Give the user one step at a time and wait for "done".

1. **Account.** Open `https://enablebanking.com/cp/` and sign up with their own email (or sign in). Confirm the email if asked. The control panel has the tabs **API applications**, ASPSP status (banks), Data insights, Mock ASPSP (a test bank), Billing and **User profile**. Recommend turning on two-factor sign-in: **User profile → Multi-factor authentication → Authenticator app → Enable**. This account controls who can read the bank accounts.
2. **Application.** Tab **API applications** → add a new application.
   - Environment: **Production** (Sandbox has only test banks).
   - Key: **Generate in the browser** (use Chrome; in Safari the registration failed with "Cannot read properties of undefined"). The browser downloads `<application id>.pem` after registering. The application id is the long id shown for the application (also the file name).
   - Name `admin-assistant`, a short description, the user's email. Privacy and Terms URL may be `https://github.com/olgen/admin-assistant`.
   - Redirect URL: **`https://localhost/bank-callback`** exactly. Enable Banking only accepts https ("uses unsupported scheme" for `http://127.0.0.1…`). Nothing listens at that address, so after the bank's confirmation the browser shows "This site can't be reached": expected. The address bar then holds the one-time code; the user copies the whole address and gives it to you (it never leaves the Mac, and without the application's key it is useless).
   - Register.
3. **Link your accounts.** The new application shows as **Inactive**. Choose **Activate by linking accounts** (not "Request activation", which is for apps offered to others), pick the country and bank (e.g. Germany, N26) and confirm in the bank's app. Repeat for other banks (Revolut). Afterwards the application shows as restricted and active.
4. **Give the assistant the key.** Ask for the application id and where the `.pem` is (usually `~/Downloads/<id>.pem`; `ls ~/Downloads/*.pem` finds it). Call `bank_sign_in` with `applicationId` and `privateKeyPath`. It copies the key into `~/.admin-assistant/bank/` (readable only by the user) and checks it with Enable Banking; the result shows the environment and the registered redirect URLs. Then ask the user to delete the copy in Downloads (they do it; it's their file).
5. **Connect the bank.** Call `bank_sign_in` with `bank` (e.g. `"N26"`; `country` defaults to DE; Revolut is listed under its own country, try `country: "LT"` if DE doesn't find it). An unknown name lists the banks Enable Banking has. The bank's page opens in the browser: the user signs in there and confirms in the bank's app. The browser then ends on "This site can't be reached" at `https://localhost/bank-callback?…`: the user copies the full address from the address bar, and you pass it to `bank_sign_in` as `redirectedTo`. It must be from this sign-in (it checks), and the code expires within minutes, so don't wait long.
6. **Check.** `bank_accounts` lists the accounts (IBAN, days of consent left). N26 also lists each Space as an account without IBAN; that's normal. `bank_transactions` with `limit: 5`: tell the user only how many transactions came back and the newest date, not their content, unless they ask.

## Afterwards

- Record the account in its matter (`Entities/<Entity>/Matters/<Bank>`): account facts in the note, and with `matter_update` a log line, a `title`, `matter_status: open`, `next_action: Renew the bank consent`, `turn: user`, `due` = the day the consent ends.
- The bank's consent lasts up to 180 days (`daysLeft`). When it runs out, tools say so; renew with step 5 (the same call).
- Transactions are cached on this Mac for 6 hours, because banks allow only a few reads a day without the user. Pass `refresh: true` only right after a payment.
- To disconnect: the user removes the application or its linked accounts in Enable Banking's control panel, or revokes the access in the bank's app. Then delete `~/.admin-assistant/bank/` with the user's yes.

## Problems

- **"Unauthorized" or a key error in step 4:** the application id and the `.pem` don't belong together, or the application is still pending (step 3 not done).
- **"No bank sign-in is waiting" with `redirectedTo`:** the tool server restarted (new session) since the sign-in started; start again with `bank` and use the new address.
- **The bank isn't listed or the consent fails:** report Enable Banking's message as it is. Some banks only allow `psuType: "business"` for business accounts.
- **Only some accounts appear:** in restricted mode only accounts linked in step 3 are readable; link the missing one there, then repeat step 5.
