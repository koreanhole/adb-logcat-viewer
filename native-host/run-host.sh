#!/usr/bin/env bash
set -euo pipefail

DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

for candidate in \
  "$(command -v node 2>/dev/null || true)" \
  "/usr/bin/node" \
  "/usr/local/bin/node" \
  "/opt/homebrew/bin/node" \
  "/Users/koreanhole/.nvm/versions/node/v22.17.0/bin/node"
do
  if [ -n "$candidate" ] && [ -x "$candidate" ]; then
    exec "$candidate" "$DIR/host.mjs"
  fi
done

echo "Node.js binary not found" >&2
exit 1
