# ADB Logcat Viewer

Manifest V3 Chrome Extension for viewing real-time `adb logcat` streams directly over **WebUSB** (no local server required) as well as Android Emulators via an optional local ADB bridge and saved `.log`/`.txt` files.

## Features
- **USB Direct (Zero Setup)**: Install the extension, click **Connect USB**, and stream live `logcat` directly from USB-connected Android devices via Chrome WebUSB (`navigator.usb`).
- **Local Bridge (Optional, for Emulators / Wi-Fi ADB)**: Connects to Android Emulators or TCP devices via `npm run bridge` (`http://127.0.0.1:27183`).
- **Saved Log File Viewer**: Open `.log`/`.txt` files via file picker or drag-and-drop.
- **Level, Tag, and Message Filtering**:
  - Toggle log levels `V`, `D`, `I`, `W`, `E`, `F`.
  - Filter `Tag` and `Message` independently with `OR` / `AND` operators, quoted phrases, `-exclude` terms, and `Aa` case sensitivity.
- **Focused Developer UI**: Virtualized log table, clickable tags, auto-scroll follow, line wrapping, filtered log export, and a row Detail Inspector (`Escape` to close).

## Quick Start

### 1. Install into Chrome
1. Download and extract the latest `adb-logcat-viewer-chrome-extension-*.zip` from [GitHub Releases](https://github.com/koreanhole/adb-logcat-viewer/releases) (or build locally with `npm install && npm run build`).
2. Open `chrome://extensions`, enable **Developer mode**, and click **Load unpacked** -> select the extracted folder (or `dist/`).

### 2. Stream Real-Time Logcat (USB Physical Device)
1. Click the **ADB Logcat Viewer** extension icon in Chrome.
2. In the default **USB Direct** tab, click **Connect USB**, select your Android device, and accept the USB debugging prompt on your phone.
   *(If a local `adb` server on your computer is already holding the USB interface, run `adb kill-server` once.)*

### 3. Stream Android Emulator (Optional Local Bridge)
For Android Emulators (such as `emulator-5554`), switch to the **Local Bridge** tab and run:
```bash
npm run bridge
```

## Spec-Driven Development (SDD)
All new features and bug fixes follow GitHub Spec Kit SDD (`/speckit-specify` -> `/speckit-plan` -> `/speckit-tasks` -> `/speckit-implement` -> `/speckit-converge`). See `.specify/memory/constitution.md` and `AGENTS.md`.

## Chrome Web Store Publishing
See [docs/chrome-webstore-setup.md](docs/chrome-webstore-setup.md) for one-time Chrome Web Store Developer Dashboard setup and automated CI publishing via GitHub Actions.
