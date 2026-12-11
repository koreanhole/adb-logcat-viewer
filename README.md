# ADB Logcat Viewer

Manifest V3 Chrome Extension for viewing real-time `adb logcat` streams directly over **WebUSB** and inspecting saved `.log`/`.txt` files — completely standalone with zero local server setup.

## Features
- **Live USB Logcat & Screen Mirroring (WebUSB + Scrcpy)**: Install the extension, click **Connect USB**, and stream both live `logcat` and real-time Android screen mirroring (`scrcpy`) with touch, scroll, and hardware navigation buttons (`Back`, `Home`, `Recents`, `Power`, `Vol +`, `Vol -`).
- **Resizable Split Workspace (ChatGPT Dark Theme)**: Top pane for screen mirroring & device controls, bottom pane for logcat filtering & inspection, separated by a draggable resize handle.
- **Saved Log File Viewer**: Open `.log`/`.txt` files via file picker or drag-and-drop.
- **Level, Tag, and Message Filtering**:
  - Toggle log levels `V`, `D`, `I`, `W`, `E`, `F`.
  - Filter `Tag` and `Message` independently with `OR` / `AND` operators, quoted phrases, `-exclude` terms, and `Aa` case sensitivity.
- **Focused Developer UI**: Virtualized log table, clickable tags, auto-scroll follow, line wrapping, filtered log export, and a row Detail Inspector (`Escape` to close).

## Quick Start

### 1. Install into Chrome
1. Download and extract the latest `adb-logcat-viewer-chrome-extension-*.zip` from [GitHub Releases](https://github.com/koreanhole/adb-logcat-viewer/releases) (or build locally with `npm install && npm run build`).
2. Open `chrome://extensions`, enable **Developer mode**, and click **Load unpacked** -> select the extracted folder (or `dist/`).

### 2. Stream Real-Time Logcat & Mirror Screen
- **Physical USB Device (Zero Setup)**: Click **Connect USB**, select your Android device, and accept the USB debugging prompt on your phone.
- **Android Emulator & Host ADB (One-Time Chrome Native Host)**: Run `./native-host/install.sh <EXTENSION_ID>` once (or `./native-host/install.sh` for the default unpacked `dist/` ID). Chrome will automatically manage the ADB connection whenever you open the extension — no manual server needed.
- Click **Start Logcat** and **Start Mirror** simultaneously to inspect logs and control the screen in real time.

## Spec-Driven Development (SDD)
All new features and bug fixes follow GitHub Spec Kit SDD (`/speckit-specify` -> `/speckit-plan` -> `/speckit-tasks` -> `/speckit-implement` -> `/speckit-converge`). See `.specify/memory/constitution.md` and `AGENTS.md`.

## Chrome Web Store Publishing
See [docs/chrome-webstore-setup.md](docs/chrome-webstore-setup.md) for one-time Chrome Web Store Developer Dashboard setup and automated CI publishing via GitHub Actions.
