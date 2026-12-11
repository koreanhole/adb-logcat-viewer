# Feature Specification: Native Messaging ADB Connector & Live Mirror/Logcat Verification

**Feature Branch**: `006-native-adb-mirror-verify`
**Status**: Approved

## Overview
Enable both real-time `adb logcat` and in-extension `scrcpy` screen mirroring on Android Emulators (e.g., `emulator-5554`) and host-ADB devices without requiring any manual server startup, via a Chrome Native Messaging host (`com.adblogcat.host`) paired with `AdbServerClient` (`@yume-chan/adb`), while retaining WebUSB (`Connect USB`) as a built-in fallback.

## Requirements
1. **Chrome Native Messaging Host (`native-host/`)**:
   - Auto-spawned and stopped by Chrome (`chrome.runtime.connectNative('com.adblogcat.host')`).
   - Bridges `AdbServerClient` TCP traffic to `127.0.0.1:5037`, auto-starting `adb start-server` if needed.
2. **Unified `Live ADB` Toolbar**:
   - Auto-detects devices from Native ADB (`[ADB]`) and WebUSB (`[USB]`) on load and on `Refresh`.
   - Runs both `Start Logcat` and `Start Mirror` concurrently on the selected device.
3. **End-to-End Live Verification**:
   - Verify both real `logcat` streaming and real `scrcpy` video frame decoding + input control on `emulator-5554` inside Chrome.
