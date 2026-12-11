# ADB Logcat Viewer

Manifest V3 Chrome Extension and zero-dependency local ADB bridge for viewing real-time `adb logcat` streams and saved `.log`/`.txt` files.

## Features
- **Live ADB Streaming**: Connects to connected Android devices and emulators via the local ADB bridge (`http://127.0.0.1:27183`).
- **Saved Log File Viewer**: Open `.log`/`.txt` files via file picker or drag-and-drop.
- **Level, Tag, and Message Filtering**:
  - Toggle log levels `V`, `D`, `I`, `W`, `E`, `F`.
  - Filter `Tag` and `Message` independently with `OR` / `AND` operators, quoted phrases, `-exclude` terms, and `Aa` case sensitivity.
- **Focused Developer UI**: Virtualized log table, clickable tags, auto-scroll follow, line wrapping, filtered log export, and a row Detail Inspector (`Escape` to close).

## Quick Start

### 1. Build the Extension
```bash
npm install
npm test
npm run build
```

### 2. Load into Chrome
1. Open `chrome://extensions` and enable **Developer mode**.
2. Click **Load unpacked** and select the `dist/` directory (or download and extract the `.zip` from GitHub Releases).

### 3. Start the Local ADB Bridge (for Live ADB)
```bash
npm run bridge
```
Then click the **ADB Logcat Viewer** extension icon in Chrome, select your device, and click **Start**.

## Spec-Driven Development (SDD)
All new features and bug fixes follow GitHub Spec Kit SDD (`/speckit-specify` -> `/speckit-plan` -> `/speckit-tasks` -> `/speckit-implement` -> `/speckit-converge`). See `.specify/memory/constitution.md` and `AGENTS.md`.

## Chrome Web Store Publishing
See [docs/chrome-webstore-setup.md](docs/chrome-webstore-setup.md) for one-time Chrome Web Store Developer Dashboard setup and automated CI publishing via GitHub Actions.
