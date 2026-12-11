# Tasks: Zero-Install Real-Time Logcat via WebUSB

- [x] T001 Create SDD spec, plan, and tasks for `003-webusb-zero-install-logcat`
- [x] T002 Install `@yume-chan/adb`, `@yume-chan/adb-daemon-webusb`, `@yume-chan/adb-credential-web` and inspect type definitions
- [x] T003 Implement `src/core/webusb-client.ts` (`LineSplitter`, `formatWebUsbError`, `WebUsbAdbClient`)
- [x] T004 Update `viewer.html`, `src/ui/viewer.ts`, and `src/styles/viewer.css` with `USB Direct` default mode
- [x] T005 Add `tests/webusb.test.ts`, run `npm test && npm run package`, verify in real Chrome, update docs, and push to `main`
