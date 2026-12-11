# Feature Specification: ChatGPT Dark Theme & In-Extension Scrcpy Mirroring

**Feature Branch**: `005-chatgpt-theme-scrcpy-mirror`
**Status**: Approved

## Overview
Update the Chrome Extension UI to a ChatGPT dark theme, add in-extension Android screen mirroring and input control via WebUSB `scrcpy`, and organize the workspace into a resizable top/bottom split layout (mirroring & controls on top, logcat filtering & output on bottom) with a draggable horizontal resize handle.

## Requirements
1. **ChatGPT Dark Theme**:
   - `#212121` main canvas, `#171717` toolbar/header surfaces, `#2f2f2f` elevated controls, `#ececec` primary text, `#10a37f` primary accent, WCAG AA contrast across all log levels.
2. **In-Extension Scrcpy Mirroring**:
   - Bundle `scrcpy-server` binary inside `dist/assets/scrcpy-server.bin` (zero external network fetches).
   - Share the WebUSB `Adb` transport between Live Logcat and Scrcpy Mirroring so both can run concurrently on the same USB device.
   - Support pointer touch (`down`/`move`/`up`), mouse wheel scroll, and Android navigation buttons (`Back`, `Home`, `Recents`, `Power`, `Vol +`, `Vol -`).
3. **Top/Bottom Resizable Split Layout**:
   - Top pane: Screen mirroring stage + device/mirror/log controls.
   - Bottom pane: Logcat filter bar, column header, virtualized log viewport, and detail inspector.
   - Draggable and keyboard-accessible (`ArrowUp`/`ArrowDown`) horizontal resize handle (`#pane-resizer`) with `localStorage` persistence.
   - In `Log File` mode, collapse `#mirror-pane` and `#pane-resizer` so saved logs occupy the full viewport.
