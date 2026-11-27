# API surface

<!-- GENERATED FILE: run `npm run docs:generate` after changing server/app.ts. Validated in CI by `npm run check:api-docs`. -->

Registered routes in `server/app.ts` (see `openapi.yaml` for the request/response contract):

| Method | Path | Handler |
| --- | --- | --- |
| GET | `/api/rides` | ridesRoute.GET (`app/api/rides/route`) |
| POST | `/api/rides` | ridesRoute.POST (`app/api/rides/route`) |
| PATCH | `/api/rides` | ridesRoute.PATCH (`app/api/rides/route`) |
| GET | `/api/recovery` | recoveryRoute.GET (`app/api/recovery/route`) |
| POST | `/api/recovery` | recoveryRoute.POST (`app/api/recovery/route`) |
| POST | `/api/import` | importRoute.POST (`app/api/import/route`) |
| GET | `/api/phase3` | phaseThreeRoute.GET (`app/api/phase3/route`) |
| POST | `/api/phase3` | phaseThreeRoute.POST (`app/api/phase3/route`) |
| GET | `/api/zwift/worlds` | zwiftWorldsRoute.GET (`app/api/zwift/worlds/route`) |
| GET | `/api/integrations/strava/start` | stravaStartRoute.GET (`app/api/integrations/strava/start/route`) |
| GET | `/api/integrations/strava/callback` | stravaCallbackRoute.GET (`app/api/integrations/strava/callback/route`) |
| POST | `/api/integrations/strava/sync` | stravaSyncRoute.POST (`app/api/integrations/strava/sync/route`) |
| POST | `/api/integrations/strava/disconnect` | stravaDisconnectRoute.POST (`app/api/integrations/strava/disconnect/route`) |
| GET | `/api/settings/strava` | stravaSettingsRoute.GET (`./routes/strava-settings`) |
| PUT | `/api/settings/strava` | stravaSettingsRoute.PUT (`./routes/strava-settings`) |
| DELETE | `/api/settings/strava` | stravaSettingsRoute.DELETE (`./routes/strava-settings`) |
| GET | `/oauth/strava/complete` | oauthCompleteRoute.GET (`./routes/oauth-complete`) |
