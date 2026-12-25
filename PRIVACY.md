# Privacy

ScaryLetters is software you run on your own computer, with your own Google
sign-in. There is no ScaryLetters server.

The sign-in uses the project's shared Google OAuth app (or your own, if you set
one up). The app only identifies the software to Google: its maintainer gets no
access to your account, your sign-in or your data. Your sign-in is stored only
on your computer.

- **Your Google data** (mail, Drive files, calendar) is read and changed only
  on your computer, by the assistant's tool server, at your request, through
  Google's own servers. It is not sent to the authors of this software or to
  anyone else.
- **Your sign-in** is stored on your computer, in `~/.admin-assistant/google/`,
  readable only by your user account. You can revoke it at any time at
  https://myaccount.google.com/permissions.
- **The assistant's notes** are stored in the folder "Admin Assistant", in your
  own Google Drive or in another folder you choose (for example iCloud Drive).
- **Mail through Claude's Gmail connector**, if you choose it for an address,
  runs over Anthropic's connection to Google, not over this software.
- **The AI model** (Claude) sees the content the assistant reads for a task, as
  in any conversation with it. Anthropic's privacy policy applies to that.
- **Looking for updates:** every few hours the plugin fetches the version number
  and, if it is new, the changelog of this public repository from GitHub. Nothing
  about you is sent, but GitHub sees your IP address, as with any visit.

Questions: open an issue in this repository.
