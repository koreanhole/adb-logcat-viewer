# Implementation Plan: Native Messaging ADB Connector & Live Verification

1. Create `native-host/host.mjs`, `native-host/run-host.sh`, and `native-host/install.sh` (zero dependencies).
2. Add `"nativeMessaging"` permission to `public/manifest.json`.
3. Create `src/core/native-adb-client.ts` implementing `AdbServerClient.ServerConnector` over `chrome.runtime.Port`.
4. Update `src/core/scrcpy-client.ts` (`tunnelForward: true`, `framesRendered` getter).
5. Update `viewer.html` and `src/ui/viewer.ts` to unify Native ADB and WebUSB devices.
6. Add `tests/native-adb.test.ts`, run `npm test && npm run package`, install native host, verify real Mirror + Logcat on `emulator-5554` in Chrome, and push to `main`.
