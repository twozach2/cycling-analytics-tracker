// Feature flags: a typed, dependency-free registry driven by environment variables.
// Flags let new behavior ship dark and be flipped per device without a redeploy.
// Defaults are safe: a flag falls back to its default when the variable is unset
// or holds an unrecognized value.
export type FeatureFlag = "zwiftLiveSchedule" | "usageAnalytics";

const FEATURE_FLAG_ENV: Record<FeatureFlag, string> = {
  zwiftLiveSchedule: "CYCLING_FLAG_ZWIFT_LIVE_SCHEDULE",
  usageAnalytics: "CYCLING_FLAG_USAGE_ANALYTICS",
};

const DEFAULTS: Record<FeatureFlag, boolean> = {
  zwiftLiveSchedule: true,
  usageAnalytics: true,
};

const TRUTHY = new Set(["1", "true", "on", "yes"]);
const FALSY = new Set(["0", "false", "off", "no"]);

export type FeatureFlagState = {
  flag: FeatureFlag;
  envVar: string;
  rawValue: string | null;
  enabled: boolean;
  fromDefault: boolean;
};

export function isFeatureEnabled(flag: FeatureFlag, env: Record<string, string | undefined> = process.env): boolean {
  const raw = env[FEATURE_FLAG_ENV[flag]]?.trim().toLowerCase();
  if (!raw) return DEFAULTS[flag];
  if (TRUTHY.has(raw)) return true;
  if (FALSY.has(raw)) return false;
  return DEFAULTS[flag];
}

export function describeFeatureFlags(env: Record<string, string | undefined> = process.env): FeatureFlagState[] {
  return (Object.keys(DEFAULTS) as FeatureFlag[]).map((flag) => {
    const rawValue = env[FEATURE_FLAG_ENV[flag]]?.trim() ?? null;
    return {
      flag,
      envVar: FEATURE_FLAG_ENV[flag],
      rawValue,
      enabled: isFeatureEnabled(flag, env),
      fromDefault: rawValue == null || !(TRUTHY.has(rawValue.toLowerCase()) || FALSY.has(rawValue.toLowerCase())),
    };
  });
}
