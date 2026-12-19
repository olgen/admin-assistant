#!/bin/sh
# Start the bundled tool server with a Node that is new enough.
# Apps started from the Dock often lack Homebrew's PATH, so look in the usual
# places too. Writes one line to the probe log saying which Node it used.
DIR="$(cd "$(dirname "$0")" && pwd)"
LOG="$HOME/.admin-assistant/cowork-probe.log"
FROM_PATH="$(command -v node 2>/dev/null)"
NODE="$FROM_PATH"
if [ -z "$NODE" ]; then
  for c in /opt/homebrew/bin/node /opt/homebrew/opt/node*/bin/node /usr/local/bin/node "$HOME"/.nvm/versions/node/*/bin/node "$HOME"/.volta/bin/node; do
    if [ -x "$c" ]; then NODE="$c"; break; fi
  done
fi
mkdir -p "$HOME/.admin-assistant" 2>/dev/null
printf '%s server-start node_from_PATH=%s node_used=%s PATH=%s\n' "$(date -u +%FT%TZ)" "${FROM_PATH:-none}" "${NODE:-none}" "$PATH" >> "$LOG" 2>/dev/null
if [ -z "$NODE" ]; then
  echo "admin-assistant: Node.js not found. Install it with: brew install node" >&2
  exit 1
fi
exec "$NODE" "$DIR/index.mjs"
