#!/bin/sh
# Test probe for Cowork: log that this hook ran, with its input, to
# ~/.admin-assistant/cowork-probe.log. Never blocks anything.
LOG="$HOME/.admin-assistant/cowork-probe.log"
IN="$(cat)"
mkdir -p "$HOME/.admin-assistant" 2>/dev/null
printf '%s hook=%s node=%s root=%s input=%s\n' "$(date -u +%FT%TZ)" "$1" "$(command -v node || echo none)" "$CLAUDE_PLUGIN_ROOT" "$(printf '%s' "$IN" | tr '\n' ' ' | cut -c1-600)" >> "$LOG" 2>/dev/null
exit 0
