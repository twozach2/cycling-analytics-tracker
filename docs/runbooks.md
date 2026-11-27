# Runbooks

Operational playbooks for the local-first Cycling Analytics service. The app runs on a single device: the API on `127.0.0.1:8722`, the browser UI on `127.0.0.1:5173` (dev) or served by the API itself (production), and SQLite in the data directory.

Diagnostics available while the service runs:

- `GET /api/health` - liveness (`{"status":"ok","mode":"local"}`).
- `GET /api/metrics` - Prometheus counters: request rates/latency, server errors, feature usage, circuit-breaker state.
- `GET /api/debug/errors` - last 50 captured errors with request ID, route, and stack, plus the request breadcrumb trail.
- `GET /api/alerts` - active alerts (error-rate spike, Strava circuit open).

## API server will not start (EADDRINUSE)

**Symptom:** startup fails with `Error: listen EADDRINUSE: address already in use 127.0.0.1:8722` (the Electron shell shows "Port 8722 is already in use").

**Why:** only one process can bind the fixed loopback port. A second instance (dev server, preview, or the installed desktop app) is already running.

**Resolution:**

1. Find the holder: `Get-NetTCPConnection -LocalPort 8722 -State Listen | Select-Object -First 1 OwningProcess` (Windows) or `lsof -i :8722` (macOS/Linux).
2. Close the other Cycling Analytics instance, or run this one with `PORT=8723 npm start` and `CYCLING_WEB_DIR` pointing at the built `dist/`.
3. Verify with `GET /api/health`.

## Database errors (locked, corrupted, or failed migration)

**Symptom:** `SqliteError` in `GET /api/debug/errors`; rides missing after restart.

**Resolution:**

1. Stop the app. The SQLite file lives at `<data dir>/cycling.sqlite` with WAL sidecars (`-wal`, `-shm`).
2. Back up the whole data directory before touching anything (see "Data locations" in the README).
3. Delete only the `-wal`/`-shm` sidecars if the main file is intact; otherwise restore the backup.
4. Migrations run automatically at startup (`server/platform/db.ts` applies `drizzle/` in order). If a migration failed midway, restore the backup and fix the migration before relaunching; never hand-edit applied `drizzle/*.sql` files.
5. Verify `GET /api/metrics` shows requests succeeding and `GET /api/debug/errors` stays empty.

## Strava sync failing

**Symptom:** sync returns 5xx; `GET /api/debug/errors` shows `HttpResponseError` for `strava.com`; `GET /api/metrics` shows `cycling_circuit_breaker_state{breaker="strava"} 1`.

**Why:** the Strava client (`server/platform/strava-client.ts`) retries transient failures with backoff and opens a circuit breaker after repeated failures so the app stays responsive.

**Resolution:**

1. Wait for the breaker cooldown (60s) and retry from the Import tab.
2. If errors persist, disconnect and reconnect Strava in the Import tab (re-auth rotates the tokens; credentials live in the OS-encrypted store).
3. HTTP 401/403 after re-auth means the rider's Strava API application credentials are wrong - re-enter them in Import settings.
4. Rate limits (HTTP 429) are retried automatically; reduce sync frequency if they recur.

## Preview data looks stale or wrong (Windows browser preview)

**Symptom:** `npm run preview:web` shows old rides.

**Resolution:** preview data is deliberately isolated in `%LOCALAPPDATA%\CyclingAnalyticsPreview` and separate from the installed desktop app. Close the preview, delete that directory (it is regenerable), and relaunch `npm run preview:web`. Set `CYCLING_PREVIEW_DATA_DIR` to pin a different location.

## Alert fires (error-rate or circuit breaker)

1. Read the alert at `GET /api/alerts`, then the underlying failures at `GET /api/debug/errors` (each error carries its request ID - match it against the breadcrumb trail).
2. Escalation is optional and configured with `CYCLING_ALERT_WEBHOOK_URL` (Slack-style `{"text": ...}`) and `CYCLING_ALERT_GITHUB_REPO` + `CYCLING_ALERT_GITHUB_TOKEN` (opens a deduplicated GitHub issue per alert).
3. After fixing, confirm the alert resolves on the next evaluation (it disappears from `/api/alerts` and a resolution line appears in the structured log).
