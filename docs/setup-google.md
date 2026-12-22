# Using your own Google OAuth app (optional)

You don't need this to use the assistant: by default it signs in through the
project's shared Google OAuth app (the `google_sign_in` tool). Set up your own
app if you'd rather not depend on the shared one, for example when sharing the
assistant beyond a few people (Google caps unverified apps at 100 users), or
when the maintainer's project is unavailable.

Your own app is a small "OAuth client" that belongs to you. You create it once,
in about 10 minutes, in Google Cloud console. It is free and needs no billing
account.

Use the Google account the assistant should work for (your personal Gmail),
not a work account.

## 1. Open Google Cloud console

1. In your browser, sign in to the Google account the assistant should use.
2. Go to <https://console.cloud.google.com>.
3. Check the profile picture at the top right: it must be that account.
4. On a first visit, accept the Google Cloud terms.

## 2. Create a project

1. Click the project picker at the top left (it shows the current project's
   name, or "Select a project").
2. Click **New project**.
3. Fill in the form:
   - **Project name:** `admin-assistant`
   - **Project ID:** leave what Google suggests (for example
     `admin-assistant-518106`). It can't be changed later; you don't need it.
   - **Parent resource:** leave **No organization**.
4. Click **Create**.
5. Select the new project in the project picker. The top bar should now show
   **admin-assistant**, and the welcome page says "You're working in
   admin-assistant".

> **Tip:** the new project may not appear right away. If it isn't in the
> picker, wait a few seconds and reload the page; it can take a couple of
> reloads.
>
> A yellow box saying "You have N projects remaining in your quota" is only
> information. Ignore it.

## 3. Set up the consent screen

1. In the search bar at the top, type **Google Auth Platform** and open it.
   Check that the top bar still shows **admin-assistant**.
2. Click **Get started**. A four-step form, "Project configuration", opens.
3. **App Information:**
   - **App name:** `admin-assistant`
   - **User support email:** your Gmail address
   - Click **Next**.
4. **Audience:** choose **External**, then **Next**.
   - Google also shows **Internal**, but that only works for company
     (Google Workspace) accounts. With a personal Gmail it fails.
   - External does not make anything public: the app stays in *testing mode*
     and only works for the test users you add in step 4.
5. **Contact Information:** your Gmail address, then **Next**.
6. **Finish:** tick the box to agree to the Google API Services User Data
   Policy, then click **Create**.
7. A message "OAuth configuration created!" appears, and the overview says
   "You haven't configured any OAuth clients for this project yet." That's
   expected; the client comes in step 6.

## 4. Add yourself as a test user

1. In Google Auth Platform, click **Audience** in the left menu.
2. Under **Test users**, click **Add users**, enter your Gmail address and
   save.

Without this, Google refuses the sign-in later.

## 5. Turn on Gmail, Drive and Calendar

Do this three times, for **Gmail API**, **Google Drive API** and
**Google Calendar API**:

1. Type the name into the search bar at the top (for example `gmail api`) and
   pick the result marked as an API (under **Marketplace**). Searching for
   just "apis" only finds the general APIs & Services page.
2. Click **Enable**. After a few seconds the page shows **API/Service
   Details** with **Status: Enabled** and a **Disable API** button. That
   means it worked.
3. Ignore the banner "To call this API from your own applications, you may
   need to create credentials". The client comes in step 6.

> Alternative: **APIs & Services → Library** in the left menu, then search
> inside the library.

Then enable the three matching **MCP APIs** the same way. The assistant talks
to Google through these, not the plain APIs:

- **Gmail MCP API** (`gmailmcp.googleapis.com`)
- **Drive MCP API** (`drivemcp.googleapis.com`)
- **Calendar MCP API** (`calendarmcp.googleapis.com`)

If you skip this, every command fails with "… MCP API has not been used in
project … before or it is disabled", followed by a link that opens the right
page to enable it.

## 6. Create the OAuth client

1. In Google Auth Platform, click **Clients**, then **Create client**
   (or **Create OAuth client** on the overview page).
2. Fill in the form "Create OAuth client ID":
   - **Application type:** **Desktop app**
   - **Name:** `admin-assistant`
   - Tick **Use this client for an AI-powered agent**.
3. Click **Create**.
4. A box "OAuth client created" appears. Click **Download JSON**. The file
   lands in Downloads as `client_secret_….json`.

> The form notes that settings can take from 5 minutes to a few hours to take
> effect. If the sign-in in the next step fails right away, wait a bit and try
> again.
>
> Treat the downloaded file like a password: don't email it or put it in a
> shared folder. The setup in step 8 moves it to a private place.

## 7. Publish the app (or the sign-in ends after 7 days)

While the app is in **Testing**, Google ends every sign-in after 7 days and
the assistant stops working until you sign in again. Publishing it stops that.
It does not make the app public: nobody can use it without your client file,
and Google keeps showing its "hasn't verified this app" warning at sign-in.

1. Google only lets you publish once the **Branding** page has links. Click
   **Branding** in the left menu and fill in **App domain**:
   - **Application home page:** `https://github.com/olgen/admin-assistant`
   - **Application privacy policy link:**
     `https://github.com/olgen/admin-assistant/blob/main/PRIVACY.md`
   - **Application terms of service link:**
     `https://github.com/olgen/admin-assistant/blob/main/LICENSE`
   - **Authorized domains → Add domain:** `github.com`

   Leave **App logo** empty: a logo makes Google require a formal review.
   Click **Save**.
2. Click **Audience**. Under **Publishing status** ("Testing"), click
   **Publish app**, then **Confirm**.
3. The status changes to **In production**, with a user cap of 100. That's
   fine for personal use; no review is needed.

If you published after signing in, sign in once more (step 8): sign-ins made
during testing keep their 7-day limit.

## 8. Connect it to the assistant

_Will become a guided setup step; for now these are the manual commands._

1. Move the downloaded file to `~/.admin-assistant/google/oauth-client.json`
   (a folder only your user can read).
2. Sign in: in Claude, say "sign me in to Google again" (the `google_sign_in`
   tool), or from a checkout run `node tools/google-login.ts`. Once the file in
   step 1 exists, the assistant uses your client instead of the shared one.
   - It shows a sign-in link. Copy it into the browser where the right
     Google account is signed in; any browser on the same computer works.
   - "Google hasn't verified this app": expected for your own, unverified
     app; the developer it names is you. Once the app is published (step 7)
     this is a full-page warning: click **Go to admin-assistant (unsafe)** in
     the red box. Before publishing it's a smaller notice: click **Continue**.
   - On "admin-assistant wants access to your Google Account", click
     **Continue**. The note that unverified apps may lose access can be
     ignored for personal use.
   - Tick **Select all**, then **Continue**. This grants full access to
     Gmail and Drive, and
     lets it read and add calendar events.
   - The browser shows "admin-assistant is signed in" and the terminal prints
     the granted permissions. The token is saved in
     `~/.admin-assistant/google/token.json`, readable only by your user.

> **Why full Drive access:** the narrower permission ("only files you use
> with this app") lets the assistant read your scans but not move or rename
> them, because the Drive scanning app created them, not the assistant.

### Optional: Google's Workspace CLI for development

The `gwscli` command line tool is handy for trying things by hand. It keeps
its own sign-in, separate from the assistant's:

1. Register the downloaded client file with Google's Workspace CLI:
   `gwscli auth setup --oauth_client_file=<path to client_secret_….json>`
   (answer `Y` when it asks to log out existing tokens).
2. Sign in: `gwscli auth login gmail drive calendar` (asks only for limited Drive access)
   - The command prints a sign-in link in the terminal. It may also try to
     open your default browser, which might be signed in to a different
     Google account. Copy the link into the browser where the right account
     is signed in; any browser on the same computer works.
   - "Google hasn't verified this app": expected for your own, unverified
     app. Click **Continue**.
   - "admin-assistant wants access to your Google Account": tick **Select
     all**, then **Continue**.
   - The browser shows a success page and the command finishes.

> A `@googlemail.com` address shown on these pages is the same account as the
> matching `@gmail.com` address.
