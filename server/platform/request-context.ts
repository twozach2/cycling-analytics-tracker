// Request context middleware: propagates X-Request-ID through every response,
// records HTTP metrics, and appends a breadcrumb for the error tracker so any
// failure can be traced back through the exact request that triggered it.
import type { Context, Next } from "hono";
import { recordHttpRequest } from "./metrics";
import { recordBreadcrumb } from "./error-tracker";
import { createLogger, scrubUrl } from "./logger";

const log = createLogger({ component: "http" });
const REQUEST_ID_HEADER = "x-request-id";

function isValidRequestId(value: string) {
  return value.length > 0 && value.length <= 128 && /^[\w.-]+$/.test(value);
}

// Collapse dynamic segments so metric labels stay low-cardinality:
// /api/rides/7f3e... becomes /api/rides/:id.
export function normalizeRoute(pathname: string): string {
  return pathname
    .split("/")
    .map((segment) =>
      /^\d+$/.test(segment) || /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(segment)
        ? ":id"
        : segment,
    )
    .join("/");
}

export async function requestContext(context: Context, next: Next) {
  const startedAt = Date.now();
  const incoming = context.req.header(REQUEST_ID_HEADER);
  const requestId = incoming && isValidRequestId(incoming) ? incoming : crypto.randomUUID();
  context.set("requestId", requestId);

  await next();

  const route = normalizeRoute(new URL(context.req.raw.url).pathname);
  const method = context.req.method;
  const status = context.res.status;
  const durationMs = Date.now() - startedAt;
  context.res.headers.set(REQUEST_ID_HEADER, requestId);
  recordHttpRequest(route, method, status, durationMs);
  recordBreadcrumb({ at: new Date().toISOString(), requestId, method, route, status, durationMs });
  log.debug("request completed", {
    requestId,
    method,
    route,
    status,
    durationMs,
    url: scrubUrl(context.req.raw.url),
  });
}

export function requestIdFor(context: Context): string | null {
  const value = context.get("requestId");
  return typeof value === "string" ? value : null;
}
