#!/bin/sh
# Run a hook script next to this file with the Node.js the tool server uses.
# Without one (it is still being downloaded) do nothing: these hooks only keep
# the index and reminders up to date. Approval and the signature guard don't
# come through here; they are plain shell.
DIR="$(cd "$(dirname "$0")" && pwd)"
. "$DIR/../server/find-node.sh"
[ -n "$NODE" ] || exit 0
exec "$NODE" "$DIR/$1"
