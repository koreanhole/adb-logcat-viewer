# Tasks: Native Messaging ADB Connector & Live Verification

- [x] T001 Create SDD spec, plan, and tasks for `006-native-adb-mirror-verify`
- [x] T002 Implement `native-host/` (`host.mjs`, `run-host.sh`, `install.sh`) and register `com.adblogcat.host`
- [x] T003 Implement `src/core/native-adb-client.ts`, update `public/manifest.json` and `src/core/scrcpy-client.ts`
- [x] T004 Unify Native ADB + WebUSB device discovery, logcat, and scrcpy mirroring in `viewer.html` and `src/ui/viewer.ts`
- [x] T005 Add `tests/native-adb.test.ts`, run `npm test && npm run package`, verify real Mirror + Logcat on `emulator-5554` in Chrome, and push to `main`
