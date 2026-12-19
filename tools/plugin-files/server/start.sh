#!/bin/sh
# Start the bundled tool server with Node. Apps started from the Dock may lack
# Homebrew's PATH, so look in the usual places too. If there is no Node at all,
# fetch the official build from nodejs.org once (pinned version, checked
# against its SHA-256) into ~/.admin-assistant/node: no Homebrew, no admin
# password.
DIR="$(cd "$(dirname "$0")" && pwd)"

NODE_VERSION=v26.15.1
SHA_ARM64=6c0bb15defe2f5ce840456c1fbb47a9e53a5783ae6a6da0014b73bb81f0d2d20
SHA_X64=ebe87985d5839d0a8e44eadaab59b7beb8c06e5f76edd492c3f00c4859311fc9
OWN_DIR="$HOME/.admin-assistant/node/$NODE_VERSION"

NODE="$(command -v node 2>/dev/null)"
if [ -z "$NODE" ]; then
  for c in /opt/homebrew/bin/node /opt/homebrew/opt/node*/bin/node /usr/local/bin/node "$HOME"/.nvm/versions/node/*/bin/node "$HOME"/.volta/bin/node "$OWN_DIR/node"; do
    if [ -x "$c" ]; then NODE="$c"; break; fi
  done
fi

if [ -z "$NODE" ]; then
  case "$(uname -m)" in
    arm64) ARCH=arm64; SHA=$SHA_ARM64 ;;
    x86_64) ARCH=x64; SHA=$SHA_X64 ;;
    *) echo "admin-assistant: Node.js not found, and no build for $(uname -m). Install it from https://nodejs.org" >&2; exit 1 ;;
  esac
  NAME="node-$NODE_VERSION-darwin-$ARCH"
  echo "admin-assistant: Node.js not found; downloading $NAME from nodejs.org (once, about 30 MB)" >&2
  TMP="$(mktemp -d "${TMPDIR:-/tmp}/admin-assistant-node.XXXXXX")" || exit 1
  trap 'rm -rf "$TMP"' EXIT
  if ! curl -fsSL --retry 2 -o "$TMP/$NAME.tar.xz" "https://nodejs.org/dist/$NODE_VERSION/$NAME.tar.xz"; then
    echo "admin-assistant: couldn't download Node.js. Check the internet connection, or install it from https://nodejs.org" >&2
    exit 1
  fi
  GOT="$(shasum -a 256 "$TMP/$NAME.tar.xz" | cut -d' ' -f1)"
  if [ "$GOT" != "$SHA" ]; then
    echo "admin-assistant: the Node.js download didn't match its checksum; not using it. Install Node from https://nodejs.org" >&2
    exit 1
  fi
  tar -xJf "$TMP/$NAME.tar.xz" -C "$TMP" "$NAME/bin/node" || exit 1
  mkdir -p "$OWN_DIR" && mv -f "$TMP/$NAME/bin/node" "$OWN_DIR/node" || exit 1
  NODE="$OWN_DIR/node"
  rm -rf "$TMP"; trap - EXIT
fi

exec "$NODE" "$DIR/index.mjs"
