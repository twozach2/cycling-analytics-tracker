// Resilience primitives for outbound calls: retry with exponential backoff and a
// circuit breaker. Used by the Strava client so a struggling upstream fails fast
// instead of hanging every ride sync.

type Sleep = (ms: number) => Promise<void>;

const defaultSleep: Sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export class HttpResponseError extends Error {
  constructor(
    readonly status: number,
    readonly url: string,
    readonly body: string | null = null,
  ) {
    super(`Upstream ${url} responded with ${status}`);
    this.name = "HttpResponseError";
  }
}

export type RetryOptions = {
  retries?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  jitterRatio?: number;
  sleep?: Sleep;
  shouldRetry?: (error: unknown) => boolean;
};

// HTTP responses worth retrying: rate limits and upstream outages. Client errors
// (4xx other than 429) are deterministic and must fail fast.
function shouldRetryHttpError(error: unknown): boolean {
  if (error instanceof HttpResponseError) return error.status === 429 || error.status >= 500;
  return error instanceof TypeError; // network-level failure
}

type BackoffOptions = { baseDelayMs: number; maxDelayMs: number; jitterRatio: number };

function backoffDelayMs(attempt: number, options: BackoffOptions) {
  const exponential = Math.min(options.maxDelayMs, options.baseDelayMs * 2 ** attempt);
  const jitter = 1 - options.jitterRatio + Math.random() * options.jitterRatio * 2;
  return Math.max(0, Math.round(exponential * jitter));
}

export async function withRetry<T>(operation: (attempt: number) => Promise<T>, options: RetryOptions = {}): Promise<T> {
  const retries = options.retries ?? 2;
  const sleep = options.sleep ?? defaultSleep;
  const shouldRetry = options.shouldRetry ?? shouldRetryHttpError;
  const resolved = {
    baseDelayMs: options.baseDelayMs ?? 200,
    maxDelayMs: options.maxDelayMs ?? 4_000,
    jitterRatio: options.jitterRatio ?? 0.25,
  };
  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      return await operation(attempt);
    } catch (error) {
      lastError = error;
      if (attempt >= retries || !shouldRetry(error)) throw error;
      await sleep(backoffDelayMs(attempt, resolved));
    }
  }
  throw lastError;
}

export type CircuitState = "closed" | "open" | "half-open";

export class CircuitOpenError extends Error {
  constructor(
    readonly breakerName: string,
    readonly retryAtMs: number | null,
  ) {
    super(`Circuit breaker "${breakerName}" is open; outbound calls are paused until it cools down.`);
    this.name = "CircuitOpenError";
  }
}

export type CircuitBreakerOptions = {
  failureThreshold?: number;
  cooldownMs?: number;
  now?: () => number;
};

export class CircuitBreaker {
  readonly name: string;
  private readonly failureThreshold: number;
  private readonly cooldownMs: number;
  private readonly clock: () => number;
  private failures = 0;
  private currentState: CircuitState = "closed";
  private openedAtMs = 0;

  constructor(name: string, options: CircuitBreakerOptions = {}) {
    this.name = name;
    this.failureThreshold = options.failureThreshold ?? 3;
    this.cooldownMs = options.cooldownMs ?? 30_000;
    this.clock = options.now ?? Date.now;
  }

  get state(): CircuitState {
    if (this.currentState === "open" && this.clock() - this.openedAtMs >= this.cooldownMs) {
      return "half-open";
    }
    return this.currentState;
  }

  get retryAtMs(): number | null {
    return this.currentState === "open" ? this.openedAtMs + this.cooldownMs : null;
  }

  async execute<T>(operation: () => Promise<T>): Promise<T> {
    if (this.state === "open") throw new CircuitOpenError(this.name, this.retryAtMs);
    try {
      const result = await operation();
      this.recordSuccess();
      return result;
    } catch (error) {
      this.recordFailure(error);
      throw error;
    }
  }

  recordSuccess() {
    this.failures = 0;
    this.currentState = "closed";
  }

  recordFailure(error: unknown) {
    if (error instanceof CircuitOpenError) return;
    this.failures += 1;
    if (this.currentState === "half-open" || this.failures >= this.failureThreshold) {
      this.currentState = "open";
      this.openedAtMs = this.clock();
    }
  }
}

export type FetchLike = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

export type ResilientFetchOptions = {
  breaker?: CircuitBreaker;
  retry?: RetryOptions;
};

export function resilientFetch(fetchImpl: FetchLike, options: ResilientFetchOptions = {}): FetchLike {
  return async (input, init) => {
    const attempt = async () => {
      const response = await fetchImpl(input, init);
      if (response.status === 429 || response.status >= 500) {
        throw new HttpResponseError(response.status, typeof input === "string" ? input : String(input));
      }
      return response;
    };
    const guarded = options.breaker ? () => options.breaker!.execute(attempt) : attempt;
    return withRetry(guarded, { ...options.retry, shouldRetry: options.retry?.shouldRetry ?? shouldRetryHttpError });
  };
}
