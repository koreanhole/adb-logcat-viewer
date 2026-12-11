# Technical Plan: Portrait-Fit Mirror Pane, Extensible ADB Shell Panel, and Logcat Clear

## Architecture
1. **Core ADB Shell (`src/core/adb-shell.ts`)**:
   - `normalizeAdbTerminalInput(raw)` handles empty, `clear`/`cls`, `help`, `adb shell <cmd>` prefix stripping, `adb reboot`, host-only `adb <subcmd>` rejection, and direct device shell commands.
   - `runAdbShellCommand(adb, command, handlers)` prefers `adb.subprocess.shellProtocol.spawn` (separate stdout/stderr and exit code) and falls back to `adb.subprocess.noneProtocol.spawn`.
   - `NativeAdbClient.runShellCommand` and `WebUsbAdbClient.runShellCommand` wrap connection lifecycle (`createAdb`/`close` and `acquireAdb`/`releaseAdb`).
2. **UI Addon Architecture (`src/ui/addon-registry.ts`, `src/ui/adb-shell-panel.ts`)**:
   - `AddonPanelHost` renders tab buttons, isolated per-panel action containers, and tabpanels.
   - `AdbShellPanel` implements `AddonPanel` with terminal output log, command prompt, history, keyboard shortcuts, and empty/disconnected/running/error states.
3. **Viewer Layout & Logcat Clear (`viewer.html`, `src/styles/viewer.css`, `src/ui/viewer.ts`)**:
   - `#mirror-pane` flexes `.mirror-cluster` (auto width from portrait aspect ratio + compact 86px controls) next to `#addon-pane` (`flex: 1; min-width: 0`).
   - `#clear-logcat-btn` uses an inline SVG trash icon in `.filter-bar` and guards against stale stream callbacks using `logcatSessionToken`.

## Verification Plan
- Unit tests in `tests/adb-shell.test.ts` + existing Vitest suite (`npm test`).
- TypeScript check + Vite build (`npm run build`) and ZIP packaging (`npm run package`).
- Live Chrome extension E2E verification on `emulator-5554` checking mirror sizing, ADB Shell execution, and Logcat Trash clear + new log reception.
