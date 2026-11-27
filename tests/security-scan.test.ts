import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { closeDb } from "../server/platform/db.ts";
import { startServer } from "../server/index.ts";

// Dynamic security checks that hit a real, running instance of the local service
// (complementing the static analysis gates). Run in CI by .github/workflows/dast.yml.
test("the running service enforces baseline security responses", async () => {
  const dataDirectory = await mkdtemp(path.join(tmpdir(), "cycling-security-"));
  process.env.CYCLING_DATA_DIR = dataDirectory;
  process.env.CYCLING_MIGRATIONS_DIR = path.resolve("drizzle");
  const server = startServer(0);
  await once(server, "listening");
  const address = server.address();
  assert(address && typeof address === "object");
  const origin = `http://127.0.0.1:${address.port}`;
  try {
    // Baseline security headers on API and static responses.
    const health = await fetch(`${origin}/api/health`);
    assert.equal(health.headers.get("x-content-type-options"), "nosniff");
    assert.equal(health.headers.get("referrer-policy"), "no-referrer");
    assert.equal(health.headers.get("x-frame-options"), "DENY");
    const shell = await fetch(`${origin}/`);
    assert.equal(shell.headers.get("x-content-type-options"), "nosniff");

    // Hostile request IDs are never echoed back into responses or logs.
    const hostile = await fetch(`${origin}/api/health`, { headers: { "x-request-id": "<script>alert(1)</script>" } });
    const echoed = hostile.headers.get("x-request-id") ?? "";
    assert.doesNotMatch(echoed, /[<>"]/);
    assert.match(echoed, /^[0-9a-f-]{36}$/);

    // Server failures return generic JSON without stack traces or framework fingerprints.
    const broken = await fetch(`${origin}/api/rides`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{not json",
    });
    assert.equal(broken.status, 500);
    const body = (await broken.json()) as Record<string, unknown>;
    assert.deepEqual(Object.keys(body), ["error"]);
    assert.equal(body.error, "The local service could not complete that request.");
    assert.equal(broken.headers.get("x-powered-by"), null);

    // Unknown API paths fall through to the SPA shell, never a listing or an error dump.
    const unknown = await fetch(`${origin}/api/does-not-exist`);
    assert.match(unknown.headers.get("content-type") ?? "", /^text\/html/);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    closeDb();
    delete process.env.CYCLING_DATA_DIR;
    delete process.env.CYCLING_MIGRATIONS_DIR;
    await rm(dataDirectory, { recursive: true, force: true });
  }
});
