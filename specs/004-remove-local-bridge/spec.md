# Feature Specification: Remove Local Bridge Dependencies

**Feature Branch**: `004-remove-local-bridge`
**Status**: Approved

## Overview
Remove the local HTTP/SSE ADB bridge (`bridge/server.mjs`, `npm run bridge`), `Local Bridge` UI mode, and `host_permissions` so the Chrome Extension is 100% standalone, using only WebUSB (`Live USB`) for real-time `adb logcat` and `Log File` for saved logs.

## Requirements
1. Delete `bridge/server.mjs`, `src/core/bridge-client.ts`, and `tests/bridge.test.ts`.
2. Remove `"bridge"` script from `package.json` and `"host_permissions"` from `public/manifest.json`.
3. Simplify the UI to two tabs: `Live USB` (default) and `Log File`, with zero references to `npm run bridge` or `Bridge offline`.
4. Update documentation and publish a new GitHub Release `.zip` artifact.
