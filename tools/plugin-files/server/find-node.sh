# Sourced by start.sh and by hooks/run.sh: sets NODE to a Node.js on this Mac that
# is new enough, or to nothing. Apps started from the Dock may lack Homebrew's
# PATH, so look in the usual places too, and last at the copy start.sh downloads.
NODE_VERSION=v26.15.1
OWN_DIR="$HOME/.admin-assistant/node/$NODE_VERSION"

# 22.18 or newer (the server needs node:sqlite and a current JavaScript engine).
# An older one starts and then fails with errors nobody understands.
new_enough() {
  V="$("$1" --version 2>/dev/null)" || return 1
  V="${V#v}"
  MAJOR="${V%%.*}"
  MINOR="${V#*.}"
  MINOR="${MINOR%%.*}"
  case "$MAJOR$MINOR" in ''|*[!0-9]*) return 1 ;; esac
  [ "$MAJOR" -gt 22 ] || { [ "$MAJOR" -eq 22 ] && [ "$MINOR" -ge 18 ]; }
}

NODE=""
for c in "$(command -v node 2>/dev/null)" /opt/homebrew/bin/node /opt/homebrew/opt/node*/bin/node /usr/local/bin/node "$HOME"/.nvm/versions/node/*/bin/node "$HOME"/.volta/bin/node "$OWN_DIR/node"; do
  if [ -x "$c" ] && new_enough "$c"; then NODE="$c"; break; fi
done
