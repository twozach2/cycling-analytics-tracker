// Micro-benchmarks for hot domain logic. Run with `npm run bench`.
// Results are machine-dependent; use them to catch regressions, not for absolute numbers.
import { performance } from "node:perf_hooks";
import { buildCoachReport, type CoachRide } from "../lib/coach.ts";
import { deriveRideMetrics } from "../lib/metrics.ts";

function syntheticRides(count: number): CoachRide[] {
  const rides: CoachRide[] = [];
  const start = Date.UTC(2026, 6, 1);
  for (let index = 0; index < count; index += 1) {
    const startedMs = start + index * 26 * 3_600_000;
    const averagePower = 150 + (index % 11) * 7;
    const averageHeartRate = 120 + (index % 13) * 2;
    rides.push({
      id: `bench-${index}`,
      name: `Bench ride ${index}`,
      date: new Date(startedMs).toISOString(),
      trainingType: index % 3 === 0 ? "Zone 2" : index % 3 === 1 ? "Tempo" : "Recovery",
      context: index % 7 === 0 ? "benchmark" : "ordinary",
      environment: index % 2 === 0 ? "indoor" : "outdoor",
      movingTimeSeconds: 3_600 + index * 60,
      trainingLoad: 80 + (index % 17) * 6,
      intensityFactor: 0.62 + (index % 9) * 0.03,
      averagePower,
      averageHeartRate,
      powerHeartRateRatio: averageHeartRate > 0 ? averagePower / averageHeartRate : 0,
      classificationConfidence: index % 5 === 0 ? "moderate" : "high",
      dataQualityLevel: index % 5 === 0 ? "moderate" : "high",
    });
  }
  return rides;
}

function run(name: string, iterations: number, operation: () => void) {
  operation(); // warm-up
  const startedAt = performance.now();
  for (let index = 0; index < iterations; index += 1) operation();
  const elapsedMs = performance.now() - startedAt;
  const perCallMs = elapsedMs / iterations;
  console.log(
    `${name.padEnd(34)} ${iterations.toLocaleString()} iterations in ${elapsedMs.toFixed(1)}ms (${perCallMs.toFixed(4)}ms per call)`,
  );
}

const rides = syntheticRides(500);

run("deriveRideMetrics", 10_000, () => {
  deriveRideMetrics({
    movingTimeSeconds: 3_600,
    averagePowerWatts: 210,
    normalizedPowerWatts: 240,
    averageHeartRateBpm: 142,
    ftpWatts: 250,
  });
});

run("buildCoachReport (500 rides)", 100, () => {
  buildCoachReport({
    rides,
    readinessScore: 72,
    subjective: { sleepQuality: 3, motivation: 4, legFreshness: "normal", bodyCondition: "normal" },
    checkInRecorded: true,
    referenceDate: new Date("2026-09-01T09:00:00Z"),
  });
});
