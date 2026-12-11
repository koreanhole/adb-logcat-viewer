#!/usr/bin/env bash
set -euo pipefail

DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
HOST_NAME="com.adblogcat.host"
TARGET_DIR="${HOME}/Library/Application Support/Google/Chrome/NativeMessagingHosts"
mkdir -p "$TARGET_DIR"

EXT_ID="${1:-nmkbchodhnnpbannomgcnlhokgdgkmdj}"

cat > "${TARGET_DIR}/${HOST_NAME}.json" <<EOF
{
  "name": "${HOST_NAME}",
  "description": "ADB Logcat Viewer Native Messaging Host",
  "path": "${DIR}/run-host.sh",
  "type": "stdio",
  "allowed_origins": [
    "chrome-extension://${EXT_ID}/"
  ]
}
EOF

echo "Installed ${TARGET_DIR}/${HOST_NAME}.json for extension ${EXT_ID}"
