# Agent Guidelines — ADB Logcat Viewer

## Mandatory SDD Workflow (Antigravity + Specify)
All new features, UI changes, and bug fixes in this repository MUST be developed using GitHub Spec Kit SDD:
1. `/speckit-specify <description>` — Create or update feature/bug specification under `specs/`.
2. `/speckit-plan` — Update technical design and verification plan.
3. `/speckit-tasks` — Generate ordered tasks.
4. `/speckit-implement` — Implement changes with unit tests (`npm test`) and build verification (`npm run build`).
5. `/speckit-converge` — Verify implementation matches specification before pushing to `main`.

## Commands
- `npm test` — Run Vitest unit tests.
- `npm run build` — Type-check, build extension into `dist/`, and copy manifest/icons.
- `npm run bridge` — Start local ADB bridge on `http://127.0.0.1:27183`.
- `npm run package` — Build and package `dist/` into `release/`.
