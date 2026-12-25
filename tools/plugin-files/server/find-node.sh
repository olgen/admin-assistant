# Sourced by start.sh and by hooks/run.sh: sets NODE to a Node.js on this Mac, or
# to nothing. Apps started from the Dock may lack Homebrew's PATH, so look in the
# usual places too, and last at the copy start.sh downloads.
NODE_VERSION=v26.15.1
OWN_DIR="$HOME/.admin-assistant/node/$NODE_VERSION"

NODE="$(command -v node 2>/dev/null)"
if [ -z "$NODE" ]; then
  for c in /opt/homebrew/bin/node /opt/homebrew/opt/node*/bin/node /usr/local/bin/node "$HOME"/.nvm/versions/node/*/bin/node "$HOME"/.volta/bin/node "$OWN_DIR/node"; do
    if [ -x "$c" ]; then NODE="$c"; break; fi
  done
fi
