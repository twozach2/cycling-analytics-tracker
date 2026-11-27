import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { riders } from "../db/schema.ts";
import { closeDb, getDb, getSqlite } from "../server/platform/db.ts";
import { startServer } from "../server/index.ts";

test("listing rides keeps a bounded query count as the ride log grows", async () => {
  const dataDirectory = await mkdtemp(path.join(tmpdir(), "cycling-nplus1-"));
  process.env.CYCLING_DATA_DIR = dataDirectory;
  process.env.CYCLING_MIGRATIONS_DIR = path.resolve("drizzle");
  const queries: string[] = [];
  const server = startServer(0);
  await once(server, "listening");
  const address = server.address();
  assert(address && typeof address === "object");
  const origin = `http://127.0.0.1:${address.port}`;
  // better-sqlite3 v13 removed its profiling hooks, so query counting instruments
  // statement preparation instead: drizzle prepares every statement it executes.
  const rawPrepare = getSqlite().prepare.bind(getSqlite()) as (sql: string) => unknown;
  (getSqlite() as unknown as { prepare: (sql: string) => unknown }).prepare = (sql: string) => {
    queries.push(sql);
    return rawPrepare(sql);
  };
  try {
    // The real flow creates the rider during import; mirror that before saving rides.
    await getDb().insert(riders).values({ id: "local-rider", displayName: "Local rider" }).onConflictDoNothing();
    for (let index = 0; index < 12; index += 1) {
      const response = await fetch(`${origin}/api/rides`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: `N plus one ride ${index}`,
          startedAt: `2026-07-01T${String(index).padStart(2, "0")}:00:00.000Z`,
        }),
      });
      assert.equal(response.status, 201);
    }

    queries.length = 0;
    const first = await fetch(`${origin}/api/rides`);
    assert.equal(first.status, 200);
    const firstBody = (await first.json()) as { rides: unknown[] };
    assert.equal(firstBody.rides.length, 12);
    const queriesForTwelveRides = queries.length;

    queries.length = 0;
    const second = await fetch(`${origin}/api/rides`);
    assert.equal(second.status, 200);
    assert.equal(queries.length, queriesForTwelveRides, "query count must not grow with the ride log");
    assert.ok(queriesForTwelveRides <= 8, `expected a bounded query count, saw ${queriesForTwelveRides}`);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    closeDb();
    delete process.env.CYCLING_DATA_DIR;
    delete process.env.CYCLING_MIGRATIONS_DIR;
    await rm(dataDirectory, { recursive: true, force: true });
  }
});
