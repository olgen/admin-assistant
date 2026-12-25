#!/bin/sh
# Start the bundled tool server with Node. If this Mac has none that is new enough, fetch the
# official build from nodejs.org once (pinned version in find-node.sh, checked
# against its SHA-256) into ~/.admin-assistant/node: no Homebrew, no admin
# password.
DIR="$(cd "$(dirname "$0")" && pwd)"
. "$DIR/find-node.sh"

# Checksums of the NODE_VERSION in find-node.sh.
SHA_ARM64=6c0bb15defe2f5ce840456c1fbb47a9e53a5783ae6a6da0014b73bb81f0d2d20
SHA_X64=ebe87985d5839d0a8e44eadaab59b7beb8c06e5f76edd492c3f00c4859311fc9

if [ -z "$NODE" ]; then
  case "$(uname -m)" in
    arm64) ARCH=arm64; SHA=$SHA_ARM64 ;;
    x86_64) ARCH=x64; SHA=$SHA_X64 ;;
    *) echo "scaryletters: no Node.js 22.18 or newer found, and no build for $(uname -m). Install it from https://nodejs.org" >&2; exit 1 ;;
  esac
  NAME="node-$NODE_VERSION-darwin-$ARCH"
  echo "scaryletters: no Node.js 22.18 or newer found; downloading $NAME from nodejs.org (once, about 30 MB)" >&2
  TMP="$(mktemp -d "${TMPDIR:-/tmp}/scaryletters-node.XXXXXX")" || exit 1
  trap 'rm -rf "$TMP"' EXIT
  if ! curl -fsSL --retry 2 -o "$TMP/$NAME.tar.xz" "https://nodejs.org/dist/$NODE_VERSION/$NAME.tar.xz"; then
    echo "scaryletters: couldn't download Node.js. Check the internet connection, or install it from https://nodejs.org" >&2
    exit 1
  fi
  GOT="$(shasum -a 256 "$TMP/$NAME.tar.xz" | cut -d' ' -f1)"
  if [ "$GOT" != "$SHA" ]; then
    echo "scaryletters: the Node.js download didn't match its checksum; not using it. Install Node from https://nodejs.org" >&2
    exit 1
  fi
  tar -xJf "$TMP/$NAME.tar.xz" -C "$TMP" "$NAME/bin/node" || exit 1
  mkdir -p "$OWN_DIR" && mv -f "$TMP/$NAME/bin/node" "$OWN_DIR/node" || exit 1
  NODE="$OWN_DIR/node"
  rm -rf "$TMP"; trap - EXIT
fi

exec "$NODE" "$DIR/index.mjs"
