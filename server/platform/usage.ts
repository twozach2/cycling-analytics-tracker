// Product usage analytics — local-first and privacy-preserving. Feature usage
// counters are persisted in the on-device SQLite database and exposed through
// /api/metrics. No data ever leaves the device; the whole system can be turned
// off with CYCLING_FLAG_USAGE_ANALYTICS=off.
import { sql } from "drizzle-orm";
import { featureUsage } from "../../db/schema";
import { isFeatureEnabled } from "../../lib/feature-flags";
import { getDb } from "./db";
import { recordFeatureUsage } from "./metrics";

export type UsageFeature = "ride_imported" | "ride_saved" | "strava_sync" | "recovery_checkin";

export async function recordUsage(feature: UsageFeature) {
  if (!isFeatureEnabled("usageAnalytics")) return;
  const now = new Date().toISOString();
  await getDb()
    .insert(featureUsage)
    .values({ feature, count: 1, lastUsedAt: now })
    .onConflictDoUpdate({
      target: featureUsage.feature,
      set: { count: sql`${featureUsage.count} + 1`, lastUsedAt: now },
    });
  recordFeatureUsage(feature);
}

export function usageSnapshot(): Array<{ feature: string; count: number; lastUsedAt: string }> {
  return getDb()
    .select({ feature: featureUsage.feature, count: featureUsage.count, lastUsedAt: featureUsage.lastUsedAt })
    .from(featureUsage)
    .all();
}
