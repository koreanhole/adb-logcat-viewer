# Agent Guidelines — ADB Logcat Viewer

## Mandatory SDD Workflow (Antigravity + Specify)
All new features, UI changes, and bug fixes in this repository MUST be developed using GitHub Spec Kit SDD:
1. `/speckit-specify <description>` — Create or update feature/bug specification under `specs/`.
2. `/speckit-plan` — Update technical design and verification plan.
3. `/speckit-tasks` — Generate ordered tasks.
4. `/speckit-implement` — Implement changes with unit tests (`npm test`) and build verification (`npm run build`).
5. `/speckit-converge` — Verify implementation matches specification before pushing to `main`.

## Versioning
- Every feature, UI change, or bug fix MUST bump the version (semver: patch for fixes, minor for features) in BOTH `package.json` and `public/manifest.json`, then run `npm run build` so `dist/manifest.json` reflects the new version.

## Commands
- `npm test` — Run Vitest unit tests.
- `npm run build` — Type-check, build extension into `dist/`, and copy manifest/icons.
- `npm run package` — Build and package `dist/` into `release/`.
