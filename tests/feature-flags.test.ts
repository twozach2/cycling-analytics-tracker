import assert from "node:assert/strict";
import test from "node:test";
import { describeFeatureFlags, isFeatureEnabled } from "../lib/feature-flags.ts";

test("feature flags default to enabled when unset", () => {
  assert.equal(isFeatureEnabled("zwiftLiveSchedule", {}), true);
  assert.equal(isFeatureEnabled("usageAnalytics", {}), true);
});

test("feature flags honor explicit environment overrides", () => {
  const off = { CYCLING_FLAG_ZWIFT_LIVE_SCHEDULE: "off" };
  assert.equal(isFeatureEnabled("zwiftLiveSchedule", off), false);
  const on = { CYCLING_FLAG_USAGE_ANALYTICS: "0" };
  assert.equal(isFeatureEnabled("usageAnalytics", on), false);
  const forced = { CYCLING_FLAG_ZWIFT_LIVE_SCHEDULE: "1" };
  assert.equal(isFeatureEnabled("zwiftLiveSchedule", forced), true);
});

test("unrecognized values fall back to the documented default", () => {
  assert.equal(isFeatureEnabled("zwiftLiveSchedule", { CYCLING_FLAG_ZWIFT_LIVE_SCHEDULE: "maybe" }), true);
});

test("describeFeatureFlags reports the env var, raw value, and decision source", () => {
  const described = describeFeatureFlags({ CYCLING_FLAG_USAGE_ANALYTICS: "off" });
  const usage = described.find((entry) => entry.flag === "usageAnalytics");
  assert.equal(usage?.envVar, "CYCLING_FLAG_USAGE_ANALYTICS");
  assert.equal(usage?.rawValue, "off");
  assert.equal(usage?.enabled, false);
  assert.equal(usage?.fromDefault, false);
  const zwift = described.find((entry) => entry.flag === "zwiftLiveSchedule");
  assert.equal(zwift?.rawValue, null);
  assert.equal(zwift?.enabled, true);
  assert.equal(zwift?.fromDefault, true);
});
