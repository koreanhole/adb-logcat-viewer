# Implementation Plan: ChatGPT Dark Theme & In-Extension Scrcpy Mirroring

1. Install `@yume-chan/adb-scrcpy`, `@yume-chan/scrcpy`, `@yume-chan/scrcpy-decoder-webcodecs`, and `@yume-chan/fetch-scrcpy-server`.
2. Update `scripts/prepare-extension.mjs` to copy `server.bin` into `dist/assets/scrcpy-server.bin`.
3. Add reference-counted `acquireAdb`/`releaseAdb` to `src/core/webusb-client.ts`.
4. Implement `src/core/scrcpy-client.ts` (`ScrcpyMirrorSession`, `mapPointerToDevice`, `clampSplitHeight`).
5. Update `src/styles/viewer.css`, `viewer.html`, and `src/ui/viewer.ts` with ChatGPT dark theme, top/bottom split layout, drag handle, and scrcpy input bindings.
6. Add `tests/scrcpy-layout.test.ts`, run `npm test && npm run package`, run Chrome CDP E2E verification, and push to `main`.
