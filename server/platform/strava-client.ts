// Shared Strava HTTP client: every outbound Strava call goes through a single
// circuit breaker with retry + exponential backoff, so an outage or rate limit
// fails fast with a clear error instead of hanging every ride sync.
import { CircuitBreaker, resilientFetch, type FetchLike } from "../../lib/resilience";
import { setCircuitBreakerState } from "./metrics";

const stravaBreaker = new CircuitBreaker("strava", { failureThreshold: 4, cooldownMs: 60_000 });

const resilientStravaFetch: FetchLike = resilientFetch((input, init) => fetch(input, init), {
  breaker: stravaBreaker,
  retry: { retries: 2, baseDelayMs: 300, maxDelayMs: 3_000 },
});

export async function stravaFetch(input: string | URL | Request, init?: RequestInit): Promise<Response> {
  try {
    return await resilientStravaFetch(input, init);
  } finally {
    setCircuitBreakerState("strava", stravaBreaker.state);
  }
}
