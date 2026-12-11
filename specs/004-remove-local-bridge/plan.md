# Implementation Plan: Remove Local Bridge Dependencies

1. Delete `bridge/`, `src/core/bridge-client.ts`, and `tests/bridge.test.ts`.
2. Remove `bridge` script from `package.json` and `host_permissions` from `public/manifest.json`.
3. Remove `AdbDevice` from `src/core/types.ts` and bridge mentions from `src/core/webusb-client.ts`.
4. Simplify `viewer.html` and `src/ui/viewer.ts` to `Live USB` + `Log File`.
5. Update `tests/webusb.test.ts`, `README.md`, `AGENTS.md`, `.specify/memory/constitution.md`, and `docs/chrome-webstore-setup.md`.
6. Verify 0 `bridge` references, run `npm test && npm run package`, run Chrome CDP E2E, and push to `main`.
