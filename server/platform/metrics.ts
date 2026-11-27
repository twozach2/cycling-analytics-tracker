// In-memory application metrics with a Prometheus text exposition endpoint.
// Request counters, latency accumulators, error counts, feature usage, and
// circuit-breaker gauges are all recorded here by the request middleware.

type Labels = Record<string, string | number>;

type Series = { labels: Labels; value: number };

const counters = new Map<string, Map<string, Series>>();
const gauges = new Map<string, Map<string, Series>>();

function keyOf(labels: Labels) {
  return JSON.stringify(labels);
}

function add(series: Map<string, Map<string, Series>>, name: string, labels: Labels, delta: number) {
  const byName = series.get(name) ?? new Map<string, Series>();
  const existing = byName.get(keyOf(labels));
  byName.set(keyOf(labels), { labels, value: (existing?.value ?? 0) + delta });
  series.set(name, byName);
}

function set(series: Map<string, Map<string, Series>>, name: string, labels: Labels, value: number) {
  const byName = series.get(name) ?? new Map<string, Series>();
  byName.set(keyOf(labels), { labels, value });
  series.set(name, byName);
}

export function recordHttpRequest(route: string, method: string, status: number, durationMs: number) {
  add(counters, "cycling_http_requests_total", { route, method, status: String(status) }, 1);
  add(counters, "cycling_http_request_duration_ms_sum", { route }, durationMs);
  add(counters, "cycling_http_request_duration_ms_count", { route }, 1);
}

export function recordServerError(route: string) {
  add(counters, "cycling_server_errors_total", { route }, 1);
}

export function recordFeatureUsage(feature: string) {
  add(counters, "cycling_feature_usage_total", { feature }, 1);
}

export function setCircuitBreakerState(name: string, state: "closed" | "open" | "half-open") {
  set(
    gauges,
    "cycling_circuit_breaker_state",
    { breaker: name },
    state === "open" ? 1 : state === "half-open" ? 0.5 : 0,
  );
}

export function circuitBreakerState(name: string): number | null {
  return gauges.get("cycling_circuit_breaker_state")?.get(JSON.stringify({ breaker: name }))?.value ?? null;
}

export type MetricLine = { metric: string; labels: Labels; value: number };

export function snapshotCounters(): MetricLine[] {
  const lines: MetricLine[] = [];
  for (const [metric, byName] of counters) {
    for (const series of byName.values()) lines.push({ metric, labels: series.labels, value: series.value });
  }
  return lines.sort(
    (a, b) => a.metric.localeCompare(b.metric) || JSON.stringify(a.labels).localeCompare(JSON.stringify(b.labels)),
  );
}

function snapshotGauges(): MetricLine[] {
  const lines: MetricLine[] = [];
  for (const [metric, byName] of gauges) {
    for (const series of byName.values()) lines.push({ metric, labels: series.labels, value: series.value });
  }
  return lines.sort(
    (a, b) => a.metric.localeCompare(b.metric) || JSON.stringify(a.labels).localeCompare(JSON.stringify(b.labels)),
  );
}

function formatLabels(labels: Labels) {
  const entries = Object.entries(labels).sort(([a], [b]) => a.localeCompare(b));
  if (!entries.length) return "";
  return `{${entries.map(([key, value]) => `${key}="${String(value).replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`).join(",")}}`;
}

export function renderPrometheus(
  persistedFeatureUsage: Array<{ feature: string; count: number; lastUsedAt: string }> = [],
): string {
  const lines: string[] = [];
  const emitted = new Set<string>();
  const emitType = (metric: string, type: "counter" | "gauge") => {
    if (emitted.has(metric)) return;
    emitted.add(metric);
    lines.push(`# TYPE ${metric} ${type}`);
  };
  for (const line of snapshotCounters()) emitType(line.metric, "counter");
  for (const line of snapshotGauges()) emitType(line.metric, "gauge");
  for (const line of snapshotCounters()) lines.push(`${line.metric}${formatLabels(line.labels)} ${line.value}`);
  for (const line of snapshotGauges()) lines.push(`${line.metric}${formatLabels(line.labels)} ${line.value}`);
  emitType("cycling_feature_usage_persisted_total", "counter");
  for (const entry of [...persistedFeatureUsage].sort((a, b) => a.feature.localeCompare(b.feature))) {
    lines.push(`cycling_feature_usage_persisted_total{feature="${entry.feature}"} ${entry.count}`);
  }
  return `${lines.join("\n")}\n`;
}

export function resetMetricsForTests() {
  counters.clear();
  gauges.clear();
}
