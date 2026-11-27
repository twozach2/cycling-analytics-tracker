import { deriveHeartRateZones, type HeartRateZoneDistribution } from "./heart-rate";
import { countActivitySampleRecords, type StreamRecordCounts } from "./stream-counts";

export type DetectedActivity = {
  name: string;
  startedAt: string;
  distanceMeters: number | null;
  movingTimeSeconds: number | null;
  elapsedTimeSeconds: number | null;
  elevationGainMeters: number | null;
  averageHeartRate: number | null;
  maximumHeartRate: number | null;
  averageCadence: number | null;
  maximumCadence: number | null;
  averagePower: number | null;
  maximumPower: number | null;
  normalizedPower: number | null;
  normalizedPowerSource: "recorded" | "computed" | "unavailable";
  sourceTrainingLoad: number | null;
  aerobicDecouplingPercent: number | null;
  pairedSampleCount: number;
  pairedCoveragePercent: number;
  variabilityIndex: number | null;
  cadenceStddev: number | null;
  cadenceTargetPercent: number | null;
  cadenceAcceptablePercent: number | null;
  cadenceLowPercent: number | null;
  cadenceHighPercent: number | null;
  first15HeartRate: number | null;
  final15HeartRate: number | null;
  heartRateZones: HeartRateZoneDistribution | null;
  powerDuration: Array<{ durationSeconds: number; bestPowerWatts: number }>;
  sampleCount: number;
  streamSampleCounts: StreamRecordCounts;
  environment: "virtual" | "indoor" | "outdoor";
  workoutSubtype: "trainer_workout" | "race" | null;
  warnings: string[];
};

export type ActivitySample = {
  time: number | null;
  latitude: number | null;
  longitude: number | null;
  elevation: number | null;
  heartRate: number | null;
  cadence: number | null;
  power: number | null;
  distance: number | null;
};

const POWER_DURATION_TARGETS_SECONDS = [5, 15, 30, 60, 120, 300, 480, 600, 900, 1200, 1800, 2700, 3600, 5400] as const;

const numberOrNull = (value: string | null | undefined) => {
  if (!value) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

const textByLocalName = (element: Element, names: string[]) => {
  const match = Array.from(element.getElementsByTagName("*")).find((candidate) =>
    names.includes(candidate.localName.toLowerCase()),
  );
  return match?.textContent?.trim() ?? null;
};

const average = (values: Array<number | null>) => {
  const valid = values.filter((value): value is number => value !== null && value > 0);
  return valid.length ? valid.reduce((sum, value) => sum + value, 0) / valid.length : null;
};

const maximum = (values: Array<number | null>) => {
  const valid = values.filter((value): value is number => value !== null);
  return valid.length ? Math.max(...valid) : null;
};

const round = (value: number, digits = 1) => {
  const scale = 10 ** digits;
  return Math.round(value * scale) / scale;
};

const NORMALIZED_POWER_WINDOW_SECONDS = 30;

function derivePowerStatistics(samples: ActivitySample[]) {
  const segments = continuousPowerSegments(normalizePowerSamples(samples));
  let totalPower = 0;
  let totalSeconds = 0;
  let fourthPowerTotal = 0;
  let rollingWindowCount = 0;

  for (const segment of segments) {
    const startTime = segment[0].time;
    const endTime = segment.at(-1)!.time;
    if (endTime <= startTime) continue;
    let sampleIndex = 0;
    let currentPower = Math.max(0, segment[0].power);
    const rollingPower: number[] = [];
    let rollingTotal = 0;

    // Resample continuous power at one-second intervals. Holding the most recent
    // sample preserves lower-frequency recordings without bridging pauses or
    // device dropouts, which continuousPowerSegments has already separated.
    for (let time = startTime; time < endTime; time += 1000) {
      while (sampleIndex + 1 < segment.length && segment[sampleIndex + 1].time <= time) {
        sampleIndex += 1;
        currentPower = Math.max(0, segment[sampleIndex].power);
      }
      totalPower += currentPower;
      totalSeconds += 1;
      rollingPower.push(currentPower);
      rollingTotal += currentPower;
      if (rollingPower.length > NORMALIZED_POWER_WINDOW_SECONDS) rollingTotal -= rollingPower.shift()!;
      if (rollingPower.length === NORMALIZED_POWER_WINDOW_SECONDS) {
        fourthPowerTotal += (rollingTotal / NORMALIZED_POWER_WINDOW_SECONDS) ** 4;
        rollingWindowCount += 1;
      }
    }
  }

  const fallbackPower = samples
    .map((sample) => sample.power)
    .filter((value): value is number => value !== null && value >= 0 && Number.isFinite(value));
  const averagePower = totalSeconds
    ? round(totalPower / totalSeconds)
    : fallbackPower.length
      ? round(fallbackPower.reduce((sum, value) => sum + value, 0) / fallbackPower.length)
      : null;
  const normalizedPower = rollingWindowCount ? round((fourthPowerTotal / rollingWindowCount) ** 0.25) : null;
  const variabilityIndex =
    normalizedPower !== null && averagePower !== null && averagePower > 0
      ? round(normalizedPower / averagePower, 3)
      : null;
  return { averagePower, normalizedPower, variabilityIndex };
}

export function deriveStreamMetrics(samples: ActivitySample[], lthrBpm?: number | null) {
  const power = derivePowerStatistics(samples);
  const cadence = samples
    .map((sample) => sample.cadence)
    .filter((value): value is number => value !== null && value > 0);
  const cadenceMean = cadence.length ? cadence.reduce((sum, value) => sum + value, 0) / cadence.length : null;
  const cadenceStddev =
    cadenceMean === null
      ? null
      : Math.sqrt(cadence.reduce((sum, value) => sum + (value - cadenceMean) ** 2, 0) / cadence.length);
  const cadencePercent = (predicate: (value: number) => boolean) =>
    cadence.length ? round((cadence.filter(predicate).length / cadence.length) * 100) : null;

  const paired = samples.filter(
    (sample) => sample.power !== null && sample.power > 0 && sample.heartRate !== null && sample.heartRate > 0,
  );
  let aerobicDecouplingPercent: number | null = null;
  if (paired.length >= 40) {
    const bucketCount = 10;
    const buckets = Array.from({ length: bucketCount }, () => [] as ActivitySample[]);
    const timed = paired.filter((sample) => sample.time !== null).sort((a, b) => a.time! - b.time!);
    const firstTime = timed.at(0)?.time ?? null;
    const lastTime = timed.at(-1)?.time ?? null;
    const useTimeBuckets =
      timed.length >= paired.length * 0.8 && firstTime !== null && lastTime !== null && lastTime > firstTime;
    const ordered = useTimeBuckets ? timed : paired;
    ordered.forEach((sample, index) => {
      const progress = useTimeBuckets
        ? (sample.time! - firstTime!) / (lastTime! - firstTime!)
        : index / Math.max(1, ordered.length - 1);
      buckets[Math.min(bucketCount - 1, Math.floor(progress * bucketCount))].push(sample);
    });
    const efficiency = (values: ActivitySample[]) => {
      const power = average(values.map((sample) => sample.power));
      const heartRate = average(values.map((sample) => sample.heartRate));
      return power !== null && heartRate !== null && heartRate > 0 ? power / heartRate : null;
    };
    const median = (values: number[]) => {
      if (!values.length) return null;
      const sorted = [...values].sort((a, b) => a - b);
      const midpoint = Math.floor(sorted.length / 2);
      return sorted.length % 2 ? sorted[midpoint] : (sorted[midpoint - 1] + sorted[midpoint]) / 2;
    };
    const bucketEfficiencies = buckets.map((bucket) => (bucket.length >= 4 ? efficiency(bucket) : null));
    const midpoint = Math.floor(bucketCount / 2);
    const firstValues = bucketEfficiencies.slice(1, midpoint).filter((value): value is number => value !== null);
    const secondValues = bucketEfficiencies
      .slice(midpoint, bucketCount - 1)
      .filter((value): value is number => value !== null);
    const first = firstValues.length >= 3 ? median(firstValues) : null;
    const second = secondValues.length >= 3 ? median(secondValues) : null;
    if (first !== null && second !== null && first > 0)
      aerobicDecouplingPercent = round(((first - second) / first) * 100);
  }

  const timedHeartRate = samples.filter(
    (sample) => sample.time !== null && sample.heartRate !== null && sample.heartRate > 0,
  );
  const firstTime = timedHeartRate.at(0)?.time ?? null;
  const lastTime = timedHeartRate.at(-1)?.time ?? null;
  const first15HeartRate =
    firstTime === null
      ? null
      : average(
          timedHeartRate
            .filter((sample) => sample.time! <= firstTime + 15 * 60 * 1000)
            .map((sample) => sample.heartRate),
        );
  const final15HeartRate =
    lastTime === null
      ? null
      : average(
          timedHeartRate
            .filter((sample) => sample.time! >= lastTime - 15 * 60 * 1000)
            .map((sample) => sample.heartRate),
        );

  return {
    ...power,
    aerobicDecouplingPercent,
    pairedSampleCount: paired.length,
    pairedCoveragePercent: samples.length ? round((paired.length / samples.length) * 100) : 0,
    cadenceStddev: cadenceStddev === null ? null : round(cadenceStddev),
    cadenceTargetPercent: cadencePercent((value) => value >= 85 && value <= 90),
    cadenceAcceptablePercent: cadencePercent((value) => value >= 80 && value <= 95),
    cadenceLowPercent: cadencePercent((value) => value < 75),
    cadenceHighPercent: cadencePercent((value) => value > 100),
    first15HeartRate: first15HeartRate === null ? null : round(first15HeartRate),
    final15HeartRate: final15HeartRate === null ? null : round(final15HeartRate),
    heartRateZones: deriveHeartRateZones(
      samples.map((sample) => sample.heartRate),
      lthrBpm,
    ),
  };
}

type TimedPowerSample = { time: number; power: number };

function normalizePowerSamples(samples: ActivitySample[]) {
  const duplicateBuckets = new Map<number, { total: number; count: number }>();
  for (const sample of samples) {
    if (
      sample.time === null ||
      sample.power === null ||
      sample.power < 0 ||
      !Number.isFinite(sample.time) ||
      !Number.isFinite(sample.power)
    )
      continue;
    const bucket = duplicateBuckets.get(sample.time) ?? { total: 0, count: 0 };
    bucket.total += sample.power;
    bucket.count += 1;
    duplicateBuckets.set(sample.time, bucket);
  }
  return Array.from(duplicateBuckets, ([time, bucket]) => ({ time, power: bucket.total / bucket.count })).sort(
    (a, b) => a.time - b.time,
  );
}

function medianPositiveDelta(samples: TimedPowerSample[]) {
  const deltas = samples
    .slice(1)
    .map((sample, index) => sample.time - samples[index].time)
    .filter((delta) => delta > 0)
    .sort((a, b) => a - b);
  if (!deltas.length) return null;
  const midpoint = Math.floor(deltas.length / 2);
  return deltas.length % 2 === 0 ? (deltas[midpoint - 1] + deltas[midpoint]) / 2 : deltas[midpoint];
}

function continuousPowerSegments(samples: TimedPowerSample[]) {
  if (samples.length < 2) return [];
  const typicalIntervalMs = medianPositiveDelta(samples) ?? 1000;
  // Preserve legitimate lower-frequency recordings while refusing to bridge pauses,
  // auto-pause gaps, or trainer dropouts into a fictitious continuous effort.
  const maximumGapMs = Math.max(3000, Math.min(15_000, typicalIntervalMs * 3));
  const segments: TimedPowerSample[][] = [];
  let current: TimedPowerSample[] = [samples[0]];
  for (let index = 1; index < samples.length; index += 1) {
    if (samples[index].time - samples[index - 1].time > maximumGapMs) {
      if (current.length >= 2) segments.push(current);
      current = [];
    }
    current.push(samples[index]);
  }
  if (current.length >= 2) segments.push(current);
  return segments;
}

type PowerIntegral = {
  samples: TimedPowerSample[];
  cumulativeWattMilliseconds: number[];
  startTime: number;
  endTime: number;
};

function buildPowerIntegral(samples: TimedPowerSample[]): PowerIntegral {
  const cumulativeWattMilliseconds = [0];
  for (let index = 1; index < samples.length; index += 1) {
    const elapsedMs = samples[index].time - samples[index - 1].time;
    cumulativeWattMilliseconds[index] = cumulativeWattMilliseconds[index - 1] + samples[index - 1].power * elapsedMs;
  }
  return {
    samples,
    cumulativeWattMilliseconds,
    startTime: samples[0].time,
    endTime: samples.at(-1)!.time,
  };
}

function powerIntegralAt(segment: PowerIntegral, time: number) {
  if (time <= segment.startTime) return 0;
  if (time >= segment.endTime) return segment.cumulativeWattMilliseconds.at(-1)!;
  let low = 0;
  let high = segment.samples.length - 1;
  while (low + 1 < high) {
    const midpoint = Math.floor((low + high) / 2);
    if (segment.samples[midpoint].time <= time) low = midpoint;
    else high = midpoint;
  }
  return segment.cumulativeWattMilliseconds[low] + segment.samples[low].power * (time - segment.samples[low].time);
}

function bestPowerForDuration(segment: PowerIntegral, durationMs: number) {
  const latestStart = segment.endTime - durationMs;
  if (latestStart < segment.startTime) return 0;
  const candidateStarts = new Set<number>([segment.startTime, latestStart]);
  for (const sample of segment.samples) {
    if (sample.time >= segment.startTime && sample.time <= latestStart) candidateStarts.add(sample.time);
    const alignedToEnd = sample.time - durationMs;
    if (alignedToEnd >= segment.startTime && alignedToEnd <= latestStart) candidateStarts.add(alignedToEnd);
  }
  let best = 0;
  for (const start of candidateStarts) {
    const work = powerIntegralAt(segment, start + durationMs) - powerIntegralAt(segment, start);
    best = Math.max(best, work / durationMs);
  }
  return best;
}

export function derivePowerDuration(samples: ActivitySample[]) {
  const segments = continuousPowerSegments(normalizePowerSamples(samples)).map(buildPowerIntegral);
  if (!segments.length) return [];
  return POWER_DURATION_TARGETS_SECONDS.flatMap((durationSeconds) => {
    const durationMs = durationSeconds * 1000;
    const best = segments.reduce((leader, segment) => Math.max(leader, bestPowerForDuration(segment, durationMs)), 0);
    return best > 0 ? [{ durationSeconds, bestPowerWatts: round(best) }] : [];
  });
}

const haversineMeters = (a: ActivitySample, b: ActivitySample) => {
  if (a.latitude === null || a.longitude === null || b.latitude === null || b.longitude === null) return 0;
  const radians = (degrees: number) => (degrees * Math.PI) / 180;
  const earthRadius = 6_371_000;
  const dLat = radians(b.latitude - a.latitude);
  const dLon = radians(b.longitude - a.longitude);
  const lat1 = radians(a.latitude);
  const lat2 = radians(b.latitude);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return earthRadius * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
};

function parseXmlActivity(xmlText: string, filename: string, lthrBpm?: number | null): DetectedActivity {
  const document = new DOMParser().parseFromString(xmlText, "application/xml");
  if (document.querySelector("parsererror")) throw new Error("This XML file could not be read.");

  const trackpoints = Array.from(document.getElementsByTagName("*")).filter((element) =>
    ["trkpt", "trackpoint"].includes(element.localName.toLowerCase()),
  );
  if (!trackpoints.length) throw new Error("No timed track points were found in this file.");

  const samples: ActivitySample[] = trackpoints.map((point) => {
    const latitude =
      numberOrNull(point.getAttribute("lat")) ?? numberOrNull(textByLocalName(point, ["latitudedegrees"]));
    const longitude =
      numberOrNull(point.getAttribute("lon")) ?? numberOrNull(textByLocalName(point, ["longitudedegrees"]));
    const timestamp = textByLocalName(point, ["time"]);
    return {
      time: timestamp ? Date.parse(timestamp) : null,
      latitude,
      longitude,
      elevation: numberOrNull(textByLocalName(point, ["ele", "altitudemeters"])),
      heartRate: numberOrNull(textByLocalName(point, ["hr", "heartratebpm", "value"])),
      cadence: numberOrNull(textByLocalName(point, ["cad", "cadence", "runcadence"])),
      power: numberOrNull(textByLocalName(point, ["power", "watts"])),
      distance: numberOrNull(textByLocalName(point, ["distancemeters"])),
    };
  });

  const timedSamples = samples.filter((sample) => sample.time !== null);
  const firstTime = timedSamples.at(0)?.time ?? null;
  const lastTime = timedSamples.at(-1)?.time ?? null;
  const duration = firstTime !== null && lastTime !== null ? (lastTime - firstTime) / 1000 : null;

  const recordedDistances = samples.map((sample) => sample.distance).filter((value): value is number => value !== null);
  let distance = recordedDistances.length ? Math.max(...recordedDistances) : 0;
  if (!distance) {
    distance = samples.slice(1).reduce((sum, sample, index) => sum + haversineMeters(samples[index], sample), 0);
  }

  let elevationGain = 0;
  for (let index = 1; index < samples.length; index += 1) {
    const previous = samples[index - 1].elevation;
    const current = samples[index].elevation;
    if (previous !== null && current !== null && current > previous) elevationGain += current - previous;
  }

  const warnings: string[] = [];
  if (!samples.some((sample) => sample.power !== null)) warnings.push("No recorded power stream");
  if (!samples.some((sample) => sample.heartRate !== null)) warnings.push("No heart-rate stream");
  if (!samples.some((sample) => sample.cadence !== null)) warnings.push("No cadence stream");
  if (!distance) warnings.push("Distance could not be detected");

  const fileBase = filename.replace(/\.(gpx|tcx)$/i, "").replace(/[_-]+/g, " ");
  const streams = deriveStreamMetrics(samples, lthrBpm);
  const virtual = /\bzwift\b/i.test(xmlText);
  return {
    name: fileBase || "Imported ride",
    startedAt: firstTime !== null ? new Date(firstTime).toISOString() : "",
    distanceMeters: distance || null,
    movingTimeSeconds: duration,
    elapsedTimeSeconds: duration,
    elevationGainMeters: elevationGain || null,
    averageHeartRate: average(samples.map((sample) => sample.heartRate)),
    maximumHeartRate: maximum(samples.map((sample) => sample.heartRate)),
    averageCadence: average(samples.map((sample) => sample.cadence)),
    maximumCadence: maximum(samples.map((sample) => sample.cadence)),
    maximumPower: maximum(samples.map((sample) => sample.power)),
    normalizedPowerSource: streams.normalizedPower === null ? "unavailable" : "computed",
    sourceTrainingLoad: null,
    ...streams,
    powerDuration: derivePowerDuration(samples),
    sampleCount: samples.length,
    streamSampleCounts: countActivitySampleRecords(samples),
    environment: virtual ? "virtual" : "outdoor",
    workoutSubtype: null,
    warnings,
  };
}

const fitNumber = (value: unknown) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

const fitDate = (value: unknown) => {
  if (value instanceof Date && Number.isFinite(value.getTime())) return value;
  if (typeof value === "string" || typeof value === "number") {
    const parsed = new Date(value);
    if (Number.isFinite(parsed.getTime())) return parsed;
  }
  return null;
};

async function parseFitActivity(
  buffer: ArrayBuffer,
  filename: string,
  lthrBpm?: number | null,
): Promise<DetectedActivity> {
  const { Decoder, Stream } = await import("@garmin/fitsdk");
  const validationStream = Stream.fromArrayBuffer(buffer);
  if (!Decoder.isFIT(validationStream)) throw new Error("This file does not contain a valid FIT header.");

  const integrityPassed = new Decoder(Stream.fromArrayBuffer(buffer)).checkIntegrity();
  const decoder = new Decoder(Stream.fromArrayBuffer(buffer));
  const { messages, errors } = decoder.read({
    applyScaleAndOffset: true,
    expandComponents: true,
    expandSubFields: true,
    convertDateTimesToDates: true,
    mergeHeartRates: true,
  });
  const session = messages.sessionMesgs?.[0];
  const records = messages.recordMesgs ?? [];
  if (!session && !records.length)
    throw new Error("No cycling session or activity records were found in this FIT file.");

  const firstRecordTime = fitDate(records.at(0)?.timestamp);
  const lastRecordTime = fitDate(records.at(-1)?.timestamp);
  const startedAt = fitDate(session?.startTime) ?? firstRecordTime;
  const recordDuration =
    firstRecordTime && lastRecordTime
      ? Math.max(0, (lastRecordTime.getTime() - firstRecordTime.getTime()) / 1000)
      : null;
  const recordDistances = records
    .map((record) => fitNumber(record.distance))
    .filter((value): value is number => value !== null);
  const powerValues = records.map((record) => fitNumber(record.power));
  const heartRateValues = records.map((record) => fitNumber(record.heartRate));
  const cadenceValues = records.map((record) => fitNumber(record.cadence));
  const recordSamples: ActivitySample[] = records.map((record) => ({
    time: fitDate(record.timestamp)?.getTime() ?? null,
    latitude: null,
    longitude: null,
    elevation: fitNumber(record.altitude),
    heartRate: fitNumber(record.heartRate),
    cadence: fitNumber(record.cadence),
    power: fitNumber(record.power),
    distance: fitNumber(record.distance),
  }));
  let calculatedElevationGain = 0;
  for (let index = 1; index < records.length; index += 1) {
    const previous = fitNumber(records[index - 1].altitude);
    const current = fitNumber(records[index].altitude);
    if (previous !== null && current !== null && current > previous) calculatedElevationGain += current - previous;
  }

  const warnings: string[] = [];
  if (!integrityPassed) warnings.push("FIT integrity check did not pass; review detected values");
  if (errors.length) warnings.push(`${errors.length} decoder warning${errors.length === 1 ? "" : "s"}`);
  if (!powerValues.some((value) => value !== null)) warnings.push("No recorded power stream");
  if (!heartRateValues.some((value) => value !== null)) warnings.push("No heart-rate stream");
  if (!cadenceValues.some((value) => value !== null)) warnings.push("No cadence stream");

  const fileBase = filename.replace(/\.fit$/i, "").replace(/[_-]+/g, " ");
  const averagePower = fitNumber(session?.avgPower) ?? average(powerValues);
  const recordedNormalizedPower = fitNumber(session?.normalizedPower);
  const streams = deriveStreamMetrics(recordSamples, lthrBpm);
  const normalizedPower = recordedNormalizedPower ?? streams.normalizedPower;
  const subSport = String(session?.subSport ?? "")
    .toLowerCase()
    .replace(/[^a-z]/g, "");
  const virtual = subSport.includes("virtual");
  const indoor = virtual || subSport.includes("indoor");
  return {
    name: fileBase || "Imported FIT ride",
    startedAt: startedAt?.toISOString() ?? "",
    distanceMeters: fitNumber(session?.totalDistance) ?? (recordDistances.length ? Math.max(...recordDistances) : null),
    movingTimeSeconds: fitNumber(session?.totalTimerTime) ?? fitNumber(session?.totalMovingTime) ?? recordDuration,
    elapsedTimeSeconds: fitNumber(session?.totalElapsedTime) ?? recordDuration,
    elevationGainMeters: fitNumber(session?.totalAscent) ?? (calculatedElevationGain || null),
    averageHeartRate: fitNumber(session?.avgHeartRate) ?? average(heartRateValues),
    maximumHeartRate: fitNumber(session?.maxHeartRate) ?? maximum(heartRateValues),
    averageCadence: fitNumber(session?.avgCadence) ?? average(cadenceValues),
    maximumCadence: fitNumber(session?.maxCadence) ?? maximum(cadenceValues),
    maximumPower: fitNumber(session?.maxPower) ?? maximum(powerValues),
    sourceTrainingLoad: fitNumber(session?.trainingStressScore),
    ...streams,
    averagePower,
    normalizedPower,
    normalizedPowerSource:
      recordedNormalizedPower !== null ? "recorded" : normalizedPower !== null ? "computed" : "unavailable",
    variabilityIndex:
      normalizedPower !== null && averagePower !== null && averagePower > 0
        ? round(normalizedPower / averagePower, 3)
        : streams.variabilityIndex,
    powerDuration: derivePowerDuration(recordSamples),
    sampleCount: records.length,
    streamSampleCounts: countActivitySampleRecords(recordSamples),
    environment: virtual ? "virtual" : indoor ? "indoor" : "outdoor",
    workoutSubtype: null,
    warnings,
  };
}

export async function parseActivityFile(file: File, lthrBpm?: number | null): Promise<DetectedActivity> {
  const extension = file.name.split(".").at(-1)?.toLowerCase();
  if (extension === "fit") return parseFitActivity(await file.arrayBuffer(), file.name, lthrBpm);
  if (extension === "gpx" || extension === "tcx") return parseXmlActivity(await file.text(), file.name, lthrBpm);
  throw new Error("Choose an original FIT file, TCX export, or GPX activity file.");
}
