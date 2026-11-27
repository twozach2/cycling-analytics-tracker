---
name: cycling-analytics-qa
description: Bring the local Cycling Analytics app to an interactive state and verify it end to end (health, metrics, ride import, Coach guidance, observability endpoints).
---

# Cycling Analytics interactive QA

1. Install dependencies: `npm install` (better-sqlite3 ships prebuilt binaries; skip the Electron download with `ELECTRON_SKIP_BINARY_DOWNLOAD=1`).
2. Start the app: `npm run dev` (API on 127.0.0.1:8722, Vite UI on http://127.0.0.1:5173 with `/api` proxied). For the production serve use `npm run build && npm start`.
3. Verify the service is up: `GET http://127.0.0.1:8722/api/health` must return `{"status":"ok","mode":"local"}`. Every response carries an `X-Request-ID` header.
4. Drive a real interaction:
   - Open the dashboard and use the **Import** tab to load a FIT/TCX/GPX file, or `POST /api/import` with multipart form field `file`.
   - Save a ride with `POST /api/rides` (`{"name":"QA ride","startedAt":"<iso>"}`), then open Coach Mode on the dashboard and confirm guidance renders with its evidence.
   - Complete the athlete profile with `POST /api/phase3` (`{"action":"record_profile","ftpWatts":200,"weightPounds":180}`).
5. Check observability: `GET /api/metrics` (Prometheus counters incl. `cycling_feature_usage_persisted_total`), `GET /api/debug/errors` (should be empty on a healthy run), `GET /api/alerts` (no active alerts).
6. Tear down: stop the dev process with Ctrl+C. Data persists under the OS app-data directory or `CYCLING_DATA_DIR`.

Strava sync is optional and needs the rider's own API credentials (Import tab); never commit credentials, and remember outbound Strava calls go through the circuit breaker (`server/platform/strava-client.ts`).
