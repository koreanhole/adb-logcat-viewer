# Feature Specification: ADB Logcat Viewer MVP

**Feature Branch**: `001-adb-logcat-mvp`
**Status**: Approved

## Overview
A Manifest V3 Chrome Extension paired with a lightweight local ADB bridge that lets Android developers view real-time `adb logcat` streams from connected devices/emulators and inspect saved `.log`/`.txt` files in a focused, high-density log viewer.

## User Scenarios & Requirements

### US-1: Real-Time ADB Logcat Streaming
- As an Android developer, I want to select a connected device or emulator (`adb devices -l`) and stream its live `logcat` output in real time inside Chrome.
- I can start/stop streaming, refresh the device list, clear the viewer buffer, and clear the device's logcat buffer (`adb logcat -c`).
- If the local ADB bridge is not running, the UI clearly shows an actionable error state with the exact command to start it and a Retry button.

### US-2: Saved Log File Viewing
- As an Android developer, I want to open saved `.log` or `.txt` files (via file picker or drag-and-drop) and inspect them with the exact same filtering and detail tools.
- Supports `threadtime`, `time`, `brief`, and multi-line stack trace continuation lines.

### US-3: Log Level, Tag (AND/OR), and Message (AND/OR) Filtering
- **Log Level**: Toggle buttons for `V`, `D`, `I`, `W`, `E`, `F`.
- **Tag Filter**: Text input supporting multiple space- or comma-separated terms, quoted phrases, `-term` exclusions, and an explicit `OR` / `AND` operator toggle.
- **Message Filter**: Text input supporting multiple space- or comma-separated terms, quoted phrases, `-term` exclusions, and an explicit `OR` / `AND` operator toggle.
- **Case Sensitivity & Reset**: `Aa` toggle for case-sensitive matching and a `Reset` button to restore defaults.
- **Quick Tag Filter**: Clicking a tag in the log table appends it to the Tag filter.

### US-4: Focused Developer UI & Inspection
- Dense, uncluttered layout inspired by Android Studio Logcat and Pidcat.
- Virtualized scrolling capable of handling 50,000+ log lines smoothly (100,000-line ring cap in live mode).
- Auto-scroll follow that pauses automatically when scrolling up and offers a `Jump to bottom` button.
- Clicking any log row opens a compact bottom Detail Inspector with full timestamp, PID/TID, Tag, untruncated message, `Copy Line`, and `Filter Tag` actions (closable via `Escape`).
- Export filtered logs to a `.log` file and toggle line wrapping.

### US-5: CI/CD Extension Packaging
- Pushing to `main` automatically runs tests, builds the Chrome Extension, and publishes an installable `.zip` artifact on GitHub Releases.
