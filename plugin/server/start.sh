#!/bin/sh
# Start the bundled tool server with Node. Apps started from the Dock may lack
# Homebrew's PATH, so look in the usual places too.
DIR="$(cd "$(dirname "$0")" && pwd)"
NODE="$(command -v node 2>/dev/null)"
if [ -z "$NODE" ]; then
  for c in /opt/homebrew/bin/node /opt/homebrew/opt/node*/bin/node /usr/local/bin/node "$HOME"/.nvm/versions/node/*/bin/node "$HOME"/.volta/bin/node; do
    if [ -x "$c" ]; then NODE="$c"; break; fi
  done
fi
if [ -z "$NODE" ]; then
  echo "admin-assistant: Node.js not found. Install it with: brew install node" >&2
  exit 1
fi
exec "$NODE" "$DIR/index.mjs"
