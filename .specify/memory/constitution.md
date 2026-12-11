# ADB Logcat Viewer Constitution

## Core Principles

### 1. Spec-Driven Development (SDD) Mandatory
All new features, enhancements, and bug fixes MUST follow the GitHub Spec Kit SDD workflow on Antigravity:
1. `/speckit-specify` — Define user-focused requirements and acceptance criteria in `specs/<id>-<slug>/spec.md`.
2. `/speckit-plan` — Design technical architecture and verification strategy in `specs/<id>-<slug>/plan.md`.
3. `/speckit-tasks` — Break work into actionable, ordered tasks in `specs/<id>-<slug>/tasks.md`.
4. `/speckit-implement` — Implement only what is specified and verify against acceptance criteria.
5. `/speckit-converge` — Confirm codebase matches spec before merging to `main`.

### 2. Minimalism & Focused Developer UX
- Keep runtime dependencies minimal. The local ADB bridge uses only Node.js built-in modules (`node:http`, `node:child_process`, `node:url`).
- The Chrome Extension uses Manifest V3, strict TypeScript, and a virtualized log viewport without heavy UI frameworks.
- UI prioritizes information density, legibility, keyboard navigation, and zero visual clutter.

### 3. Local Security & Input Validation
- The local ADB bridge binds strictly to `127.0.0.1` (never `0.0.0.0`).
- Device serials are validated against `/^[A-Za-z0-9._:-]+$/` before passing to `adb` via `spawn` with argument arrays (never shell interpolation).
- Child `adb logcat` processes are terminated immediately when the SSE client disconnects.

### 4. Verification & Release Discipline
- Core parsing, filtering, and bridge validation logic must have automated Vitest unit tests.
- Every push to `main` runs tests, builds the MV3 extension, and publishes the `.zip` extension package as a GitHub Release artifact.
