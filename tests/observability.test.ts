import assert from "node:assert/strict";
import test from "node:test";
import { createApp } from "../server/app.ts";
import { captureError, errorCountSince, resetErrorTrackerForTests } from "../server/platform/error-tracker.ts";
import { activeAlerts, evaluateAlerts, resetAlertsForTests, setAlertTransport } from "../server/platform/alerts.ts";
import { resetMetricsForTests, setCircuitBreakerState } from "../server/platform/metrics.ts";
import { normalizeRoute } from "../server/platform/request-context.ts";

test("every response carries a request id and echoes a caller-provided one", async () => {
  const app = createApp();
  const fresh = await app.request("http://127.0.0.1:8722/api/health");
  assert.equal(fresh.status, 200);
  const generated = fresh.headers.get("x-request-id");
  assert.ok(generated && /^[0-9a-f-]{36}$/.test(generated), "expected a generated UUID request id");
  const echoed = await app.request("http://127.0.0.1:8722/api/health", {
    headers: { "x-request-id": "trace-unit-42" },
  });
  assert.equal(echoed.headers.get("x-request-id"), "trace-unit-42");
});

test("metrics endpoint exposes Prometheus counters for recorded requests", async () => {
  const app = createApp();
  await app.request("http://127.0.0.1:8722/api/health");
  const response = await app.request("http://127.0.0.1:8722/api/metrics");
  assert.match(response.headers.get("content-type") ?? "", /text\/plain/);
  const body = await response.text();
  assert.match(body, /# TYPE cycling_http_requests_total counter/);
  assert.match(body, /cycling_http_requests_total\{.*route="\/api\/health".*\} \d+/);
  assert.match(body, /cycling_http_request_duration_ms_count\{route="\/api\/health"\}/);
});

test("debug errors endpoint returns captured failures with request breadcrumbs", async () => {
  const app = createApp();
  captureError({ error: new Error("unit boom"), requestId: "req-9", route: "/api/unit" });
  const response = await app.request("http://127.0.0.1:8722/api/debug/errors");
  assert.equal(response.status, 200);
  const body = (await response.json()) as { errors: Array<{ message: string }>; breadcrumbs: unknown[] };
  assert.equal(body.errors[0]?.message, "unit boom");
  assert.ok(Array.isArray(body.breadcrumbs));
});

test("alerts fire once, deduplicate occurrences, and resolve", async () => {
  resetErrorTrackerForTests();
  resetAlertsForTests();
  const escalations: string[] = [];
  setAlertTransport(async (alert) => {
    escalations.push(alert.id);
  });
  for (let index = 0; index < 5; index += 1) captureError({ error: new Error(`e${index}`), route: "/api/x" });
  assert.ok(errorCountSince(5 * 60_000) >= 5);
  await evaluateAlerts();
  assert.deepEqual(
    activeAlerts().map((alert) => alert.id),
    ["elevated-error-rate"],
  );
  assert.deepEqual(escalations, ["elevated-error-rate"]);
  await evaluateAlerts();
  assert.equal(activeAlerts()[0]?.occurrences, 2);
  assert.equal(escalations.length, 1);
  resetErrorTrackerForTests();
  await evaluateAlerts();
  assert.deepEqual(activeAlerts(), []);
  setAlertTransport(null);
});

test("an open Strava circuit raises and clears an alert", async () => {
  resetAlertsForTests();
  resetMetricsForTests();
  setCircuitBreakerState("strava", "open");
  await evaluateAlerts();
  assert.ok(activeAlerts().some((alert) => alert.id === "strava-circuit-open"));
  setCircuitBreakerState("strava", "closed");
  await evaluateAlerts();
  assert.ok(!activeAlerts().some((alert) => alert.id === "strava-circuit-open"));
  resetMetricsForTests();
});

test("normalizeRoute collapses dynamic segments for low-cardinality metrics", () => {
  assert.equal(normalizeRoute("/api/rides/7f3e2c1a-1234-5678-9abc-def012345678"), "/api/rides/:id");
  assert.equal(normalizeRoute("/api/rides/123"), "/api/rides/:id");
  assert.equal(normalizeRoute("/api/rides"), "/api/rides");
});
