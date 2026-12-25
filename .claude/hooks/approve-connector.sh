#!/bin/sh
# PreToolUse hook for Claude's own Gmail connector: if the user reads a mail account
# through it (google_accounts, set_mail_route), sending, trashing and marking spam there
# always ask, like our own tools. Without such an account this does nothing.
# A saved draft is refused: the question would show only its id, not the mail.
# Plain shell on purpose, like require-approval.sh: it must work without Node.
PLACES="${ADMIN_ASSISTANT_STATE_DIR:-$HOME/.admin-assistant}/places.json"
grep -q '"claude_connector"' "$PLACES" 2>/dev/null || exit 0
# Quotes inside a mail's text are escaped in JSON, so only the real field matches.
if tr '\n' ' ' | grep -qE '"draftId"[[:space:]]*:[[:space:]]*"[^"]'; then
  printf '%s' '{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"scaryletters: a saved draft can not be sent this way, because the question to the user would not show the mail. Send the whole mail instead (reply, or send_message with to, subject, body and attachments), or let the user send the draft in Gmail."}}'
else
  printf '%s' '{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"ask","permissionDecisionReason":"scaryletters: this acts in your mailbox through the Gmail connector and always needs your approval. Check recipients and text."}}'
fi
