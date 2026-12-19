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
   - Name: anything, e.g. `admin-assistant`.
   - Allowed redirect URL: **`http://127.0.0.1:47123/bank-callback`** (exactly; the assistant listens there while the bank sign-in runs).
   - Private key: let the page generate it. The browser downloads a file `<application id>.pem`. The application id is the long id shown for the application (also the file name).
   - Leave the rest as it is and create the application.
   If the page refuses the `http://127.0.0.1` address (e.g. it requires https), use `https://example.com/bank-callback` instead and note it: in step 5 the user then copies the address the browser ends on.
3. **Link your accounts.** On the new application, choose **Link accounts** (activates restricted mode), pick the country and bank (e.g. Germany, N26) and confirm in the bank's app. Repeat for other banks (Revolut). Afterwards the application shows as restricted and active.
4. **Give the assistant the key.** Ask for the application id and where the `.pem` is (usually `~/Downloads/<id>.pem`; `ls ~/Downloads/*.pem` finds it). Call `bank_sign_in` with `applicationId`, `privateKeyPath`, and `redirectUrl` if it isn't the 127.0.0.1 one. It copies the key into `~/.admin-assistant/bank/` (readable only by the user) and checks it with Enable Banking; the result shows the environment and the registered redirect URLs. Then ask the user to delete the copy in Downloads (they do it; it's their file).
5. **Connect the bank.** Call `bank_sign_in` with `bank` (e.g. `"N26"`; `country` defaults to DE; Revolut is listed under its own country, try `country: "LT"` if DE doesn't find it). An unknown name lists the banks Enable Banking has. The bank's page opens in the browser: the user signs in there and confirms in the bank's app. The browser then shows "The bank is connected".
   - If the result says `waiting`, call `bank_sign_in` again with the same bank once the user is done.
   - With an https redirect URL, the browser ends on that page (an error page is fine): the user copies its full address from the address bar, and you pass it as `redirectedTo`.
6. **Check.** `bank_accounts` lists the account (IBAN, days of consent left). `bank_transactions` with `limit: 5`: tell the user only how many transactions came back and the newest date, not their content, unless they ask.

## Afterwards

- The bank's consent lasts up to 180 days (`daysLeft`). When it runs out, tools say so; renew with step 5 (the same call).
- Transactions are cached on this Mac for 6 hours, because banks allow only a few reads a day without the user. Pass `refresh: true` only right after a payment.
- To disconnect: the user removes the application or its linked accounts in Enable Banking's control panel, or revokes the access in the bank's app. Then delete `~/.admin-assistant/bank/` with the user's yes.

## Problems

- **"Unauthorized" or a key error in step 4:** the application id and the `.pem` don't belong together, or the application is still pending (step 3 not done).
- **"Can't listen on http://127.0.0.1:47123":** another program uses the port. Run `lsof -i :47123`; if it's an earlier sign-in that hung, it ends after 15 minutes. Otherwise register another port in the control panel and pass it as `redirectUrl`.
- **The bank isn't listed or the consent fails:** report Enable Banking's message as it is. Some banks only allow `psuType: "business"` for business accounts.
- **Only some accounts appear:** in restricted mode only accounts linked in step 3 are readable; link the missing one there, then repeat step 5.
