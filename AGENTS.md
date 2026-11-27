# AGENTS.md

Guidance for autonomous agents (and humans) working in this repository. Every command below is verified by `npm run check:agents-md`, and the API surface is cross-checked against `openapi.yaml` by `npm run check:api-docs`.

## Project overview

Cycling Analytics is a **local-first** cycling analytics and training-guidance app. One deployable unit ships three runtimes over the same code:

- **Web UI** - Vite + React SPA (`src/main.tsx` mounts `app/CyclingDashboard.tsx`), built to `dist/`.
- **Local API server** - Hono bound to `127.0.0.1:8722` (`server/index.ts` registers routes from `server/app.ts`; handlers live in `app/api/**/route.ts` and `server/routes/`).
- **Electron desktop shell** - `electron/main.ts` embeds the same server (bundled to `dist-electron/` by `npm run build:electron`), packaged by `electron-builder.yml`.

Data stays on the device: SQLite via better-sqlite3 + Drizzle (`db/schema.ts`, migrations in `drizzle/` run automatically at startup) and original ride files under `<data dir>/ride-files/`.

## Requirements

- Node.js `>=22.13.0` (any recent Node 22/24 works).
- npm. No external services are required; SQLite is embedded and Strava is optional.

## Setup

```bash
npm install
```

Notes:

- `better-sqlite3` ships prebuilt binaries in its tarball; no compiler toolchain is needed.
- `npm install` also downloads the Electron binary. To skip it (API/web work only), use `ELECTRON_SKIP_BINARY_DOWNLOAD=1 npm install --ignore-scripts`.

## Commands

| Command                                        | Purpose                                                                                                 |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `npm run dev`                                  | API (tsx watch, port 8722) + Vite dev UI on http://127.0.0.1:5173 with `/api` proxied                   |
| `npm run build`                                | `vite build` + `tsc --noEmit` (type check is part of the build)                                         |
| `npm start`                                    | Serve the production build from `http://127.0.0.1:8722`                                                 |
| `npm test`                                     | Full build + the whole node:test suite (files are listed explicitly)                                    |
| `npm run lint`                                 | ESLint (typescript-eslint, react, jsx-a11y, complexity/max-lines budgets)                               |
| `npm run format` / `npm run format:check`      | Prettier write/check                                                                                    |
| `npm run check:coverage`                       | Test suite under V8 coverage with a minimum-coverage gate                                               |
| `npm run check:knip`                           | Dead code / unused exports / unused dependencies (knip)                                                 |
| `npm run check:duplicates`                     | Copy-paste detection (jscpd, fails above 2% duplication)                                                |
| `npm run check:boundaries`                     | Layer boundary rules (dependency-cruiser, config in `.dependency-cruiser.cjs`)                          |
| `npm run check:files`                          | Large-file budget (fails over 512 KiB per tracked file)                                                 |
| `npm run check:todo`                           | TODO/FIXME/HACK markers must link an issue, e.g. `TODO(#123)`                                           |
| `npm run check:agents-md`                      | Validate that AGENTS.md commands and file references still exist                                        |
| `npm run docs:generate`                        | Regenerate `docs/api.md` from `server/app.ts` route registrations                                       |
| `npm run check:api-docs`                       | Check `openapi.yaml` covers exactly the routes registered in `server/app.ts`                            |
| `npm run analyze:bundle`                       | Report dist bundle sizes (raw + gzip) and enforce budgets                                               |
| `npm run bench`                                | Micro-benchmarks for hot domain logic (`scripts/bench.ts`)                                              |
| `npm run profile:cpu` / `npm run profile:heap` | V8 CPU/heap profiling of the server (`*.cpuprofile`/`*.heapprofile` open in VS Code or Chrome DevTools) |
| `npm run db:generate`                          | Generate a Drizzle migration after editing `db/schema.ts`                                               |
| `npm run dev:electron`                         | Build and launch the Electron desktop shell                                                             |
| `npm run preview:web`                          | Persistent Windows browser preview (API on 8723, data in `%LOCALAPPDATA%\CyclingAnalyticsPreview`)      |
| `npm run dist:win` / `dist:mac` / `dist:linux` | Platform installers (also `dist`, `dist:mac:unsigned`)                                                  |

## Interactive QA path

1. `npm install`
2. `npm run dev` (or `npm run build && npm start` for the production serve on port 8722)
3. Open `http://127.0.0.1:5173` (dev) or `http://127.0.0.1:8722` (production).
4. Verify the service: `GET http://127.0.0.1:8722/api/health` returns `{"status":"ok","mode":"local"}`.
5. Drive a real interaction: use the **Import** tab to load a FIT/TCX/GPX file, or `POST /api/import` with multipart `file`, then save a ride with `POST /api/rides` and open Coach Mode on the dashboard.
6. Strava is optional and gated by the rider's own API credentials (configured in the Import tab); there is no login or auth gate for local use.

Operability endpoints: `GET /api/metrics` (Prometheus text), `GET /api/debug/errors` (captured errors + request breadcrumbs), `GET /api/alerts` (active alert rules).

## Architecture and boundaries

Layer map (enforced by `npm run check:boundaries`):

- `src/`, `app/` (except `app/api/`) - browser UI. Must not import `server/`, `db/`, or `electron/`; the UI talks to the API over HTTP only.
- `app/api/**/route.ts` - server-side Hono handlers (Next-style file layout reused by the local server). Must not import UI or electron.
- `lib/` - pure domain logic (metrics, coach, parsing). No server/db/electron/UI imports; shared by UI, server, and tests.
- `db/` - Drizzle schema only (`db/schema.ts`); higher layers import db, never the reverse.
- `server/` - platform modules (`server/platform/*`) and route adapters; must not import `electron/` (Electron embeds the server).
- `electron/` - may embed `server/` and use `lib/`.

Where to change things:

- New HTTP route: create `app/api/<area>/route.ts` exporting `GET`/`POST`/... handlers, then register it in `server/app.ts` and extend `openapi.yaml` (run `npm run docs:generate`).
- Schema change: edit `db/schema.ts`, run `npm run db:generate`, review the SQL in `drizzle/`, and commit the migration plus `drizzle/meta/`.
- Domain logic: `lib/*` with unit tests; keep functions under the complexity budget.

## Testing

- Runner: `node --import tsx --test` over the files listed in the `test` script in `package.json`. **When adding a test file, add it to that list** (the suite does not auto-discover).
- `tests/local-server.test.ts` and `tests/n-plus-one.test.ts` boot the real server with a temp `CYCLING_DATA_DIR`; follow that pattern for integration tests and keep query counts bounded (the N+1 test instruments `prepare` and fails if the ride list query count grows with the log).
- Coverage gate: `npm run check:coverage` runs the suite with `--experimental-test-coverage` and enforces the threshold in `scripts/check-coverage.mjs`.
- Keep new logic in `lib/` where it can be unit-tested without a server.

## Conventions

- TypeScript `strict` mode everywhere; the build fails on type errors.
- ESLint budgets: cyclomatic complexity max **20** (error) and source files max **450** effective lines (error). Pre-existing files that exceeded the budgets are on the explicit ratchet list in `eslint.config.mjs` (warn level) - shrink them when touched; do not add new files to the list.
- Naming (enforced by `@typescript-eslint/naming-convention`): React components `PascalCase`, exported HTTP handlers `UPPER_CASE` (`GET`/`POST`), everything else `camelCase`; types/enums `PascalCase`; data-bound keys (DB columns, external API payloads) are exempt.
- Formatting by Prettier (`.prettierrc.json`); lint-staged runs on every commit via the husky pre-commit hook (`.husky/pre-commit`).
- Technical-debt markers: `TODO(#123): ...` or `FIXME(https://...)` - unlinked markers fail `npm run check:todo`.
- Commits follow the existing style (`feat: ...`, `fix: ...`).

## Feature flags

Typed registry in `lib/feature-flags.ts`, driven by environment variables with safe defaults:

- `CYCLING_FLAG_ZWIFT_LIVE_SCHEDULE` (default on) - `off` serves the deterministic fallback Zwift rotation without the live calendar fetch.
- `CYCLING_FLAG_USAGE_ANALYTICS` (default on) - `off` stops recording local feature-usage counters.

Ship risky behavior behind a flag here before enabling it by default.

## Observability and resilience

- Logging: `server/platform/logger.ts` emits JSON lines to stdout with automatic redaction of sensitive keys and URL query parameters (`token`, `code`, `authorization`, ...). Use `createLogger(...)` instead of `console.log`; level via `CYCLING_LOG_LEVEL`.
- Metrics: request counters/latencies, server errors, feature usage, and circuit-breaker state render at `GET /api/metrics` in Prometheus text format (`server/platform/metrics.ts`).
- Error tracking: failures are captured with request ID, route, and stack (`server/platform/error-tracker.ts`); inspect at `GET /api/debug/errors`.
- Alerting: `server/platform/alerts.ts` evaluates rules (error-rate spike, Strava breaker open), logs them, exposes them at `GET /api/alerts`, and can escalate via `CYCLING_ALERT_WEBHOOK_URL` (Slack-style) or open GitHub issues with `CYCLING_ALERT_GITHUB_REPO` + `CYCLING_ALERT_GITHUB_TOKEN`.
- Outbound HTTP: always call Strava through `server/platform/strava-client.ts` (`stravaFetch`), which applies retry with exponential backoff and a circuit breaker from `lib/resilience.ts`.

## Environment variables

| Variable                 | Meaning                                                              |
| ------------------------ | -------------------------------------------------------------------- |
| `CYCLING_DATA_DIR`       | Override the on-device data directory (default per-OS app data path) |
| `CYCLING_MIGRATIONS_DIR` | Override the migrations folder (packaged builds set this)            |
| `CYCLING_WEB_DIR`        | Override the built web root served by the API (defaults to `dist/`)  |
| `PORT`                   | API port (default 8722)                                              |
| `CYCLING_LOG_LEVEL`      | `debug` / `info` / `warn` / `error`                                  |
| `CYCLING_FLAG_*`         | Feature flags (see above)                                            |
| `CYCLING_ALERT_*`        | Alert escalation (see above)                                         |

See `.env.example`. There are no required secrets for local development; Strava credentials are entered in the app and stored OS-encrypted (Electron) or owner-only file (web preview).

## Validation checklist before finishing work

```bash
npm run lint
npm test
npm run check:coverage
npm run check:knip
npm run check:duplicates
npm run check:boundaries
npm run check:files
npm run check:todo
npm run check:agents-md
npm run check:api-docs
```

Incident and operational playbooks live in `docs/runbooks.md`.
