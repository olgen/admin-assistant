# Installing {{name}}: instructions for Claude Code

This page is for Claude Code, when someone hands it this address and wants {{name}} set up. People are welcome to read it too: the page for them is {{url}}.

If you were only asked what this is, explain it and don't install anything.

## What it is

{{name}} is a free, open-source plugin for Claude Code on a Mac: a personal assistant for paperwork, made for Germany. It reads mail and scanned letters, files them in the user's Google Drive, keeps track of bills and deadlines, and writes, signs and posts letters. Before it sends, signs or posts anything, the app asks the user. It is an early prototype.

- Source: {{repo}}
- Version: {{version}}
- It adds skills, a local tool server and a few hooks to Claude Code. The Google sign-in is kept on the user's Mac.
- If the Mac has no recent Node.js, the plugin downloads its own copy from nodejs.org when it first starts.

## Before you install

1. **It needs a Mac and Claude Code running on it** (in a terminal, or the Code tab of the Claude app). In a cloud session, on Windows or on Linux, stop and say so.
2. **Check whether it is already installed:** `"${CLAUDE_CODE_EXECPATH:-claude}" plugin list`. If `{{plugin}}@{{marketplace}}` is listed and enabled, skip the install and go to "After the install".
3. **Tell the user in two or three sentences** what will be installed and from where, and wait for their yes, unless they already clearly asked you to install it.

## Install

Run these two commands, one after the other. `{{marketplace}}` is the project's old name; that is expected.

```
"${CLAUDE_CODE_EXECPATH:-claude}" plugin marketplace add {{slug}}
"${CLAUDE_CODE_EXECPATH:-claude}" plugin install {{plugin}}@{{marketplace}}
```

If one fails, show the user the error and stop. Don't work around it by copying files or editing settings.

## After the install

The plugin only works in a **new session**; this one can't use it. Don't try to do the setup here. Tell the user to:

1. Open a new Claude Code session on this Mac, best in a folder of its own (for example `~/Admin`).
2. Say: **Set up {{name}}**

Also tell them what comes next, so nothing is a surprise:

- It offers to turn on automatic updates.
- They sign in with Google, best with a personal account. Google says it "hasn't verified this app", which is expected: **Advanced**, then **Go to {{marketplace}} (unsafe)**, then **Select all** and **Continue**. They do this themselves in the browser. If they would rather not, they can use their own Google app: {{repo}}/blob/main/docs/setup-google.md
- It asks for their name and postal address, then goes through a first letter or their recent mail with them.

Signature, bank account and posting letters come later, when they are first needed.

## Problems

Report them at {{repo}}/issues, or, once it is installed, say "report a problem".
