# ADB Logcat Viewer Constitution

## Core Principles

### 1. Spec-Driven Development (SDD) Mandatory
All new features, enhancements, and bug fixes MUST follow the GitHub Spec Kit SDD workflow on Antigravity:
1. `/speckit-specify` — Define user-focused requirements and acceptance criteria in `specs/<id>-<slug>/spec.md`.
2. `/speckit-plan` — Design technical architecture and verification strategy in `specs/<id>-<slug>/plan.md`.
3. `/speckit-tasks` — Break work into actionable, ordered tasks in `specs/<id>-<slug>/tasks.md`.
4. `/speckit-implement` — Implement only what is specified and verify against acceptance criteria.
5. `/speckit-converge` — Confirm codebase matches spec before merging to `main`.

### 2. Standalone Chrome Extension & Minimalism
- The extension is 100% standalone inside Chrome (Manifest V3, strict TypeScript, WebUSB via `@yume-chan/adb` + virtualized log viewport).
- No local server or external backend is required.
- UI prioritizes information density, legibility, keyboard navigation, and zero visual clutter.

### 3. Verification & Release Discipline
- Core parsing, filtering, and WebUSB client helpers must have automated Vitest unit tests.
- Every push to `main` runs tests, builds the MV3 extension, and publishes the `.zip` extension package as a GitHub Release artifact.
