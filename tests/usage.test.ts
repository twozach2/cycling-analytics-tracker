import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { closeDb } from "../server/platform/db.ts";
import { resetMetricsForTests, renderPrometheus, snapshotCounters } from "../server/platform/metrics.ts";
import { recordUsage, usageSnapshot } from "../server/platform/usage.ts";

test("feature usage counters persist per feature and honor the analytics flag", async () => {
  const dataDirectory = await mkdtemp(path.join(tmpdir(), "cycling-usage-"));
  process.env.CYCLING_DATA_DIR = dataDirectory;
  process.env.CYCLING_MIGRATIONS_DIR = path.resolve("drizzle");
  delete process.env.CYCLING_FLAG_USAGE_ANALYTICS;
  resetMetricsForTests();
  try {
    await recordUsage("ride_saved");
    await recordUsage("ride_saved");
    await recordUsage("strava_sync");

    const snapshot = usageSnapshot();
    assert.equal(snapshot.find((entry) => entry.feature === "ride_saved")?.count, 2);
    assert.equal(snapshot.find((entry) => entry.feature === "strava_sync")?.count, 1);
    assert.ok(
      snapshotCounters().some(
        (line) =>
          line.metric === "cycling_feature_usage_total" && line.labels.feature === "ride_saved" && line.value === 2,
      ),
    );
    assert.match(renderPrometheus(usageSnapshot()), /cycling_feature_usage_persisted_total\{feature="ride_saved"\} 2/);

    process.env.CYCLING_FLAG_USAGE_ANALYTICS = "off";
    await recordUsage("ride_saved");
    assert.equal(
      usageSnapshot().find((entry) => entry.feature === "ride_saved")?.count,
      2,
      "flag off must stop recording usage",
    );
  } finally {
    delete process.env.CYCLING_FLAG_USAGE_ANALYTICS;
    closeDb();
    delete process.env.CYCLING_DATA_DIR;
    delete process.env.CYCLING_MIGRATIONS_DIR;
    await rm(dataDirectory, { recursive: true, force: true });
  }
});
