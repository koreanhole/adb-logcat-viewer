#!/usr/bin/env bash
set -euo pipefail

DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
HOST_NAME="com.adblogcat.host"
EXT_ID="nmkbchodhnnpbannomgcnlhokgdgkmdj"
ADB_HOST=""
ADB_PORT=""
CUSTOM_TARGET_DIR=""

while [ $# -gt 0 ]; do
  case "$1" in
    --adb-host)
      ADB_HOST="${2:?Missing value for --adb-host}"
      shift 2
      ;;
    --adb-port)
      ADB_PORT="${2:?Missing value for --adb-port}"
      shift 2
      ;;
    --target-dir)
      CUSTOM_TARGET_DIR="${2:?Missing value for --target-dir}"
      shift 2
      ;;
    -*)
      echo "Unknown option: $1" >&2
      exit 1
      ;;
    *)
      EXT_ID="$1"
      shift
      ;;
  esac
done

chmod +x "${DIR}/run-host.sh"

if [ -n "$ADB_HOST" ] || [ -n "$ADB_PORT" ]; then
  HOST_VAL="${ADB_HOST:-127.0.0.1}"
  PORT_VAL="${ADB_PORT:-5037}"
  cat > "${DIR}/config.json" <<EOF
{
  "adbHost": "${HOST_VAL}",
  "adbPort": ${PORT_VAL}
}
EOF
  echo "Wrote ${DIR}/config.json (${HOST_VAL}:${PORT_VAL})"
fi

write_manifest() {
  local target_dir="$1"
  mkdir -p "$target_dir"
  cat > "${target_dir}/${HOST_NAME}.json" <<EOF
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
  echo "Installed ${target_dir}/${HOST_NAME}.json for extension ${EXT_ID}"
}

if [ -n "$CUSTOM_TARGET_DIR" ]; then
  write_manifest "$CUSTOM_TARGET_DIR"
  exit 0
fi

OS="$(uname -s)"
if [ "$OS" = "Darwin" ]; then
  write_manifest "${HOME}/Library/Application Support/Google/Chrome/NativeMessagingHosts"
elif [ "$OS" = "Linux" ]; then
  write_manifest "${HOME}/.config/google-chrome/NativeMessagingHosts"
  write_manifest "${HOME}/.config/chromium/NativeMessagingHosts"
  write_manifest "${HOME}/.config/google-chrome-for-testing/NativeMessagingHosts"
else
  echo "Unsupported OS: ${OS}. Pass --target-dir <dir>." >&2
  exit 1
fi
