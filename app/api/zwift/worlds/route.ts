import { getActiveZwiftWorlds, fallbackRotation } from "../../../../lib/zwift-world-rotation";
import { isFeatureEnabled } from "../../../../lib/feature-flags";

export async function GET() {
  // CYCLING_FLAG_ZWIFT_LIVE_SCHEDULE=off skips the live calendar fetch and serves
  // the deterministic fallback rotation instead.
  const rotation = isFeatureEnabled("zwiftLiveSchedule") ? await getActiveZwiftWorlds() : fallbackRotation();
  return Response.json(rotation, {
    headers: {
      "cache-control": "public, max-age=1800, s-maxage=21600, stale-while-revalidate=86400",
    },
  });
}
