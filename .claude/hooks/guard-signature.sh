#!/bin/sh
# PreToolUse hook: keep Claude's general-purpose tools (shell, file read/write,
# search) away from the stored signature image. The signature may only be
# used through the scaryletters `sign_pdf` tool, which asks the user first
# and logs every use.
#
# This is a guard rail against mistakes and manipulated instructions, not a
# security boundary: a determined program running as the user can still read
# the file.
# Plain shell on purpose, like require-approval.sh: it must work without Node.
if grep -qiE '\.admin-assistant[\\/]+signature'; then
  printf '%s' '{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"scaryletters: the signature image may only be used through the sign_pdf tool, which asks the user and logs each use. Use sign_pdf instead."}}'
fi
exit 0
