# Implementation Plan: Zero-Install Real-Time Logcat via WebUSB

## Architecture
1. **Dependencies**:
   - `@yume-chan/adb`: Core ADB protocol, `AdbDaemonTransport`, `Adb`, and `subprocess` service.
   - `@yume-chan/adb-daemon-webusb`: `AdbDaemonWebUsbDeviceManager` for Chrome WebUSB.
   - `@yume-chan/adb-credential-web`: `AdbWebCredentialStore` for RSA key generation/storage in IndexedDB.
2. **WebUSB Client (`src/core/webusb-client.ts`)**:
   - `LineSplitter`: Stateful line splitter for chunked UTF-8 logcat streams.
   - `formatWebUsbError`: Translates WebUSB/ADB errors into actionable developer guidance.
   - `WebUsbAdbClient`: Manages `getDevices()`, `requestDevice()`, `AdbDaemonTransport.authenticate`, `adb.subprocess` streaming, and `logcat -c`.
3. **UI Integration (`viewer.html`, `src/ui/viewer.ts`)**:
   - Three mode tabs: `USB Direct` (default), `Local Bridge`, `Log File`.
   - `#usb-controls` toolbar group with `Connect USB`, device selector, `Start`/`Stop`, and `Clear Device`.
