# Feature Specification: Cross-Tab Session Force-Takeover

**Feature Branch**: `008-session-takeover`
**Status**: Approved

## Overview
When another open `ADB Logcat Viewer` tab is already holding an active WebUSB (`USBDevice`) or `scrcpy` mirror session, starting Logcat, Mirror, or ADB Shell in a new tab automatically forces the previous tab to yield and release its session so the user does not have to locate and manually stop the other tab.

## Requirements
1. **Cross-Tab Handshake (`src/core/session-takeover.ts`)**:
   - Uses `BroadcastChannel('adb-logcat-viewer-session')` with `takeover-request`, `takeover-yielding`, and `takeover-done` messages.
   - Fast path when no other tab holds an active session (`probeMs` default 120ms).
   - Waits for yielding tabs to finish cleanup before acquiring the device.
2. **Hardened WebUSB Release (`src/core/webusb-client.ts`)**:
   - `releaseAdb`, `forceRelease`, and `forceReleaseAll` close both `Adb` and the underlying `USBDevice` (`raw.raw.close()`).
   - `formatWebUsbError` provides actionable `adb kill-server` / Native ADB guidance on `SecurityError: Access denied`.
   - `pagehide` releases all WebUSB handles on tab close/navigation.
