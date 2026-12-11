# Feature Specification: Zero-Install Real-Time Logcat via WebUSB

**Feature Branch**: `003-webusb-zero-install-logcat`
**Status**: Approved

## Overview
Enable real-time `adb logcat` streaming directly inside the Chrome Extension using Chrome's WebUSB API (`navigator.usb`) so users only need to install the extension without running any local server or Node.js bridge for USB-connected Android devices. Keep `Local Bridge` mode for Android Emulators and Wi-Fi ADB, and `Log File` mode for saved logs.

## User Scenarios & Requirements

### US-1: Zero-Setup USB Direct Streaming
- `USB Direct` is the default mode when opening the extension.
- Previously paired USB devices appear automatically in the device selector so the user can click `Start` immediately.
- Clicking `Connect USB` opens Chrome's WebUSB device picker, pairs the selected Android device, authenticates ADB over USB (using `AdbWebCredentialStore`), and begins streaming `logcat -v threadtime` immediately.
- Users can stop streaming and clear the device logcat buffer (`logcat -c`) directly over WebUSB.

### US-2: Actionable Error & Authorization States
- If the local `adb` daemon on the host is claiming the USB interface (`Unable to claim interface` / `NetworkError`), display a clear, actionable message explaining to run `adb kill-server` once or switch to `Local Bridge` mode.
- If the device is awaiting USB debugging confirmation on the Android screen, display an authorizing status prompt.
- Switching between `USB Direct`, `Local Bridge`, and `Log File` cleanly terminates any active stream.
