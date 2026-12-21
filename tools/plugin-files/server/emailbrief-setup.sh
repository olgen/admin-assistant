#!/bin/sh
# Save the emailbrief.de username and API key for the admin assistant.
# Run it yourself in Terminal (the assistant never sees what you type):
#   sh '<path to this file>'
# It asks for both, doesn't show the key while you type, and writes
# ~/.admin-assistant/emailbrief.json readable only by you (mode 600).
# ADMIN_ASSISTANT_STATE_DIR overrides ~/.admin-assistant (for tests).
set -e
umask 077
DIR="${ADMIN_ASSISTANT_STATE_DIR:-$HOME/.admin-assistant}"
FILE="$DIR/emailbrief.json"

ask() { # ask <prompt> <secret 0|1>
  printf '%s' "$1" >&2
  if [ "$2" = 1 ] && [ -t 0 ]; then
    stty -echo
    trap 'stty echo' EXIT INT TERM
    IFS= read -r REPLY || REPLY=""
    stty echo
    trap - EXIT INT TERM
    printf '\n' >&2
  else
    IFS= read -r REPLY || REPLY=""
  fi
}
json() { printf '%s' "$1" | sed -e 's/\\/\\\\/g' -e 's/"/\\"/g'; }

echo "emailbrief.de: save your login for the admin assistant." >&2
ask "emailbrief.de username (your account e-mail): " 0
USERNAME="$(printf '%s' "$REPLY" | sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//')"
ask "API key (not shown while you type): " 1
KEY="$(printf '%s' "$REPLY" | sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//')"

if [ -z "$USERNAME" ] || [ -z "$KEY" ]; then
  echo "Nothing saved: username and API key are both needed." >&2
  exit 1
fi
if [ -e "$FILE" ]; then
  ask "$FILE exists. Replace it? [y/N] " 0
  case "$REPLY" in y|Y|j|J) ;; *) echo "Kept the existing file." >&2; exit 0 ;; esac
fi

mkdir -p "$DIR"
chmod 700 "$DIR" 2>/dev/null || true
TMP="$FILE.tmp.$$"
printf '{\n  "username": "%s",\n  "apiKey": "%s"\n}\n' "$(json "$USERNAME")" "$(json "$KEY")" > "$TMP"
chmod 600 "$TMP"
mv "$TMP" "$FILE"
echo "Saved to $FILE (readable only by you). Tell the assistant it's done." >&2
