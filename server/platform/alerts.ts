// Custom alerting rules. The server evaluates a small set of rules whenever an
// error is captured or /api/alerts is read; firing alerts are logged, exposed at
// GET /api/alerts and GET /api/metrics, and optionally escalated:
//   - CYCLING_ALERT_WEBHOOK_URL: POSTs a Slack-style {text} message.
//   - CYCLING_ALERT_GITHUB_REPO + CYCLING_ALERT_GITHUB_TOKEN: opens a GitHub issue
//     (deduplicated per alert) so failures turn into trackable work.
import { createLogger, scrubUrl } from "./logger";
import { errorCountSince } from "./error-tracker";
import { circuitBreakerState } from "./metrics";

const log = createLogger({ component: "alerts" });

type AlertDefinition = {
  id: string;
  title: string;
  description: string;
};

export type ActiveAlert = AlertDefinition & {
  activatedAt: string;
  occurrences: number;
};

export type AlertTransport = (alert: ActiveAlert) => Promise<void>;

const ALERT_RULES: AlertDefinition[] = [
  {
    id: "elevated-error-rate",
    title: "Elevated server error rate",
    description: "Five or more server errors were captured within the last five minutes.",
  },
  {
    id: "strava-circuit-open",
    title: "Strava circuit breaker open",
    description:
      "The Strava API breaker opened after repeated failures; outbound Strava calls pause until it cools down.",
  },
];

const ERROR_RATE_WINDOW_MS = 5 * 60_000;
const ERROR_RATE_THRESHOLD = 5;

const active = new Map<string, ActiveAlert>();
let transport: AlertTransport | null = defaultTransport();

function defaultTransport(): AlertTransport | null {
  const webhookUrl = process.env.CYCLING_ALERT_WEBHOOK_URL?.trim();
  const repo = process.env.CYCLING_ALERT_GITHUB_REPO?.trim();
  const token = process.env.CYCLING_ALERT_GITHUB_TOKEN?.trim();
  if (!webhookUrl && !(repo && token)) return null;
  return async (alert) => {
    const text = `**Cycling Analytics alert: ${alert.title}**\n${alert.description}\nOccurrences: ${alert.occurrences}`;
    if (webhookUrl) {
      await fetch(webhookUrl, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text }),
      });
    }
    if (repo && token) {
      const response = await fetch(`https://api.github.com/repos/${repo}/issues`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${token}`,
          "content-type": "application/json",
          accept: "application/vnd.github+json",
        },
        body: JSON.stringify({
          title: `[cycling-analytics] ${alert.title}`,
          body: `${alert.description}\n\nAutomated alert \`${alert.id}\` first fired at ${alert.activatedAt} and has occurred ${alert.occurrences} time(s).`,
          labels: ["automated-alert"],
        }),
      });
      if (!response.ok) throw new Error(`GitHub issue creation failed with ${response.status}`);
    }
  };
}

export function setAlertTransport(next: AlertTransport | null) {
  transport = next;
}

function ruleIsFiring(rule: AlertDefinition, now: number): boolean {
  if (rule.id === "elevated-error-rate") return errorCountSince(ERROR_RATE_WINDOW_MS, now) >= ERROR_RATE_THRESHOLD;
  if (rule.id === "strava-circuit-open") return circuitBreakerState("strava") === 1;
  return false;
}

async function escalate(alert: ActiveAlert) {
  const current = transport;
  if (!current) return;
  try {
    await current(alert);
  } catch (error) {
    log.warn("alert escalation failed", {
      alertId: alert.id,
      error: error instanceof Error ? error.message : String(error),
      url:
        typeof error === "object" && error && "url" in error
          ? scrubUrl(String((error as { url?: unknown }).url))
          : undefined,
    });
  }
}

export async function evaluateAlerts(now = Date.now()): Promise<ActiveAlert[]> {
  for (const rule of ALERT_RULES) {
    const firing = ruleIsFiring(rule, now);
    const existing = active.get(rule.id);
    if (firing && existing) {
      existing.occurrences += 1;
      continue;
    }
    if (firing && !existing) {
      const alert: ActiveAlert = { ...rule, activatedAt: new Date(now).toISOString(), occurrences: 1 };
      active.set(rule.id, alert);
      log.warn("alert fired", { alertId: alert.id, title: alert.title });
      await escalate(alert);
      continue;
    }
    if (!firing && existing) {
      active.delete(rule.id);
      log.info("alert resolved", { alertId: rule.id });
    }
  }
  return activeAlerts();
}

export function activeAlerts(): ActiveAlert[] {
  return [...active.values()].sort((a, b) => a.id.localeCompare(b.id));
}

export function resetAlertsForTests() {
  active.clear();
}
