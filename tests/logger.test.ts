import assert from "node:assert/strict";
import test from "node:test";
import { createLogger, redactValue, scrubUrl } from "../server/platform/logger.ts";

test("redaction strips sensitive values at any depth", () => {
  const redacted = redactValue({
    authorization: "Bearer abc",
    nested: { client_secret: "s", ok: 1 },
    list: [{ refreshToken: "r" }],
    code: "oauth-code",
    safe: "value",
  }) as {
    authorization: string;
    nested: { client_secret: string; ok: number };
    list: Array<{ refreshToken: string }>;
    code: string;
    safe: string;
  };
  assert.equal(redacted.authorization, "[redacted]");
  assert.equal(redacted.nested.client_secret, "[redacted]");
  assert.equal(redacted.nested.ok, 1);
  assert.equal(redacted.list[0]!.refreshToken, "[redacted]");
  assert.equal(redacted.code, "[redacted]");
  assert.equal(redacted.safe, "value");
});

test("URL scrubbing hides sensitive query parameters but keeps the rest", () => {
  const scrubbed = scrubUrl("http://127.0.0.1:8722/api/integrations/strava/callback?code=abc123&state=xyz");
  assert.match(scrubbed, /code=%5Bredacted%5D/);
  assert.match(scrubbed, /state=xyz/);
  assert.equal(scrubUrl("not-a-url"), "not-a-url");
});

test("logger emits JSON lines, filters by level, and inherits bindings", () => {
  const lines: string[] = [];
  const log = createLogger(
    { component: "test" },
    { write: (line) => lines.push(line), level: "info", now: () => "2026-01-01T00:00:00.000Z" },
  );
  log.debug("hidden", { token: "x" });
  log.info("visible", { rideId: "r1", password: "p" });
  log.child({ requestId: "req-1" }).warn("child works");
  assert.equal(lines.length, 2);
  const visible = JSON.parse(lines[0]!) as Record<string, unknown>;
  assert.equal(visible.ts, "2026-01-01T00:00:00.000Z");
  assert.equal(visible.level, "info");
  assert.equal(visible.msg, "visible");
  assert.equal(visible.component, "test");
  assert.equal(visible.rideId, "r1");
  assert.equal(visible.password, "[redacted]");
  const childLine = JSON.parse(lines[1]!) as Record<string, unknown>;
  assert.equal(childLine.requestId, "req-1");
  assert.equal(childLine.level, "warn");
});
