#!/bin/sh
# PreToolUse hook: force an approval prompt for outbound actions.
# Returning permissionDecision "ask" makes Claude show the prompt even when the
# tool was previously set to "always allow".
# Plain shell on purpose: a hook that can't start doesn't stop anything, so this
# one must not need Node (many Macs have none).
IN="$(cat)"
TOOL="$(printf '%s' "$IN" | sed -n 's/.*"tool_name"[[:space:]]*:[[:space:]]*"\([A-Za-z0-9_-]*\)".*/\1/p' | head -n 1)"
printf '{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"ask","permissionDecisionReason":"scaryletters: %s acts on your behalf outside this computer and always needs your approval."}}' "${TOOL:-this action}"
