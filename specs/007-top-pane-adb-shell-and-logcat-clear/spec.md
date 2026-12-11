# Feature Specification: Portrait-Fit Mirror Pane, Extensible ADB Shell Panel, and Logcat Clear

**Feature Branch**: `007-top-pane-adb-shell-and-logcat-clear`
**Status**: Approved

## Overview
1. Optimize the top workspace for widescreen (16:9) monitors by fitting the scrcpy mirror stage and its navigation controls to the device's portrait aspect ratio and vertical pane height, while dedicating the remaining right-hand space to an extensible addon panel host (`#addon-pane`).
2. Ship the first addon panel: an interactive **ADB Shell** terminal for controlling the connected Android device over Native ADB or WebUSB.
3. Replace the separate toolbar clear buttons with an Android Studio-style Logcat Trash icon button in the log filter bar that clears both the viewer and device `logcat -c` buffer and seamlessly continues streaming new logs.

## Requirements
1. **Compact Portrait-Fit Mirror Cluster**:
   - `#mirror-stage` fits the vertical pane height using `--mirror-aspect` (default `9 / 16`, updated dynamically from `onVideoSize(w, h)`).
   - `#mirror-controls` sits tightly beside `#mirror-stage` inside `.mirror-cluster`.
   - Zero horizontal overflow; pointer coordinate mapping remains exact.
2. **Extensible Addon Panel Host & ADB Shell Terminal**:
   - `AddonPanelHost` (`src/ui/addon-registry.ts`) manages tabs, contextual action bars, panel containers, and device context updates so future tools can be registered without layout changes.
   - `AdbShellPanel` (`src/ui/adb-shell-panel.ts`) executes device shell commands via `NativeAdbClient.runShellCommand` / `WebUsbAdbClient.runShellCommand`, supports streaming stdout/stderr, command history (`ArrowUp`/`ArrowDown`), `Ctrl+C` / `Stop`, `Ctrl+L` / `Clear`, and `help`.
3. **Android Studio-Style Logcat Clear**:
   - Single Trash icon button (`#clear-logcat-btn`) in `.filter-bar`.
   - Clears `allEntries`, `filteredEntries`, and inspector immediately; in Live ADB mode with a ready device, stops any active stream, runs `logcat -c`, and resumes streaming if it was active.
