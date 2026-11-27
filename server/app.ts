import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { serveStatic } from "@hono/node-server/serve-static";
import { Hono } from "hono";
import * as importRoute from "../app/api/import/route";
import * as stravaCallbackRoute from "../app/api/integrations/strava/callback/route";
import * as stravaDisconnectRoute from "../app/api/integrations/strava/disconnect/route";
import * as stravaStartRoute from "../app/api/integrations/strava/start/route";
import * as stravaSyncRoute from "../app/api/integrations/strava/sync/route";
import * as phaseThreeRoute from "../app/api/phase3/route";
import * as recoveryRoute from "../app/api/recovery/route";
import * as ridesRoute from "../app/api/rides/route";
import * as zwiftWorldsRoute from "../app/api/zwift/worlds/route";
import * as stravaSettingsRoute from "./routes/strava-settings";
import * as oauthCompleteRoute from "./routes/oauth-complete";
import { activeAlerts, evaluateAlerts } from "./platform/alerts";
import { captureError, recentBreadcrumbs, recentErrors } from "./platform/error-tracker";
import { createLogger, scrubUrl } from "./platform/logger";
import { recordServerError, renderPrometheus } from "./platform/metrics";
import { normalizeRoute, requestContext, requestIdFor } from "./platform/request-context";
import { usageSnapshot } from "./platform/usage";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const webRoot = process.env.CYCLING_WEB_DIR?.trim()
  ? path.resolve(process.env.CYCLING_WEB_DIR)
  : path.join(projectRoot, "dist");

const log = createLogger({ component: "server" });

type RequestHandler = (request: Request) => Response | Promise<Response>;

function handle(handler: RequestHandler) {
  return (context: { req: { raw: Request } }) => handler(context.req.raw);
}

export function createApp() {
  const app = new Hono();

  app.use("*", requestContext);

  // Baseline security headers on every response, including the static SPA shell.
  app.use("*", async (context, next) => {
    await next();
    context.res.headers.set("x-content-type-options", "nosniff");
    context.res.headers.set("referrer-policy", "no-referrer");
    context.res.headers.set("x-frame-options", "DENY");
  });

  app.get("/api/health", (context) => context.json({ status: "ok", mode: "local" }));
  app.get("/api/rides", handle(ridesRoute.GET));
  app.post("/api/rides", handle(ridesRoute.POST));
  app.patch("/api/rides", handle(ridesRoute.PATCH));
  app.get("/api/recovery", handle(recoveryRoute.GET));
  app.post("/api/recovery", handle(recoveryRoute.POST));
  app.post("/api/import", handle(importRoute.POST));
  app.get("/api/phase3", handle(phaseThreeRoute.GET));
  app.post("/api/phase3", handle(phaseThreeRoute.POST));
  app.get("/api/zwift/worlds", handle(zwiftWorldsRoute.GET));
  app.get("/api/integrations/strava/start", handle(stravaStartRoute.GET));
  app.get("/api/integrations/strava/callback", handle(stravaCallbackRoute.GET));
  app.post("/api/integrations/strava/sync", handle(stravaSyncRoute.POST));
  app.post("/api/integrations/strava/disconnect", handle(stravaDisconnectRoute.POST));
  app.get("/api/settings/strava", handle(stravaSettingsRoute.GET));
  app.put("/api/settings/strava", handle(stravaSettingsRoute.PUT));
  app.delete("/api/settings/strava", handle(stravaSettingsRoute.DELETE));
  app.get("/oauth/strava/complete", handle(oauthCompleteRoute.GET));

  app.get("/api/metrics", (context) =>
    context.text(renderPrometheus(usageSnapshot()), 200, {
      "content-type": "text/plain; version=0.0.4; charset=utf-8",
    }),
  );
  app.get("/api/debug/errors", (context) => context.json({ errors: recentErrors(), breadcrumbs: recentBreadcrumbs() }));
  app.get("/api/alerts", (context) => {
    void evaluateAlerts().catch(() => undefined);
    return context.json({ active: activeAlerts() });
  });

  app.use("*", serveStatic({ root: webRoot }));
  app.get("*", async (context) => {
    const html = await readFile(path.join(webRoot, "index.html"), "utf8");
    return context.html(html);
  });

  app.onError((error, context) => {
    const route = normalizeRoute(new URL(context.req.raw.url).pathname);
    const requestId = requestIdFor(context);
    captureError({ error, requestId, route });
    recordServerError(route);
    log.error("request failed", {
      requestId,
      method: context.req.method,
      route,
      url: scrubUrl(context.req.raw.url),
      errorName: error instanceof Error ? error.name : "UnknownError",
      errorMessage: error instanceof Error ? error.message : String(error),
      stack: error instanceof Error ? (error.stack ?? null) : null,
    });
    void evaluateAlerts().catch(() => undefined);
    return context.json({ error: "The local service could not complete that request." }, 500);
  });

  return app;
}
