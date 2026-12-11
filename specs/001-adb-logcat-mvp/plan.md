# Implementation Plan: ADB Logcat Viewer MVP

## Architecture
1. **Local ADB Bridge (`bridge/server.mjs`)**:
   - Zero-dependency Node.js (>=20) HTTP + SSE server bound to `127.0.0.1:27183`.
   - Endpoints: `GET /api/health`, `GET /api/devices`, `GET /api/logcat/stream?serial=...`, `POST /api/logcat/clear?serial=...`.
   - Batches logcat lines (~50ms) over SSE to keep UI updates smooth.
2. **Core Engine (`src/core/`)**:
   - `types.ts`: `LogLevel`, `LogEntry`, `LogicalOperator`, `FilterState`.
   - `parser.ts`: `parseLogLine`, `parseLogText` supporting `threadtime`, `time`, `brief`, headers, and stack trace continuations.
   - `filter.ts`: `tokenizeQuery`, `matchesTerms`, `matchesFilter`, `filterEntries` with `AND`/`OR`, quoted phrases, `-exclude`, and case sensitivity.
   - `bridge-client.ts`: Typed HTTP + `EventSource` client for the local bridge.
3. **Chrome Extension MV3 (`public/manifest.json`, `src/background.ts`, `viewer.html`, `src/ui/`)**:
   - Action button opens or focuses `viewer.html` in a full browser tab.
   - `src/ui/virtual-list.ts`: Windowed DOM renderer for high-throughput log display.
   - `src/ui/viewer.ts`: State management, toolbar, filter bar, drag-and-drop file loading, detail inspector, and empty/loading/error states.
4. **Build, Test & Release**:
   - `vite` + `tsc --noEmit` + `vitest`.
   - `.github/workflows/release.yml` builds, tests, zips `dist/`, and publishes a GitHub Release on every push to `main`.
