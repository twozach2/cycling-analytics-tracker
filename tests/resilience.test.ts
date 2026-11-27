import assert from "node:assert/strict";
import test from "node:test";
import {
  CircuitBreaker,
  CircuitOpenError,
  HttpResponseError,
  resilientFetch,
  withRetry,
  type FetchLike,
} from "../lib/resilience.ts";

test("withRetry retries transient failures with exponential backoff", async () => {
  const delays: number[] = [];
  let attempts = 0;
  const result = await withRetry(
    async (attempt) => {
      attempts += 1;
      if (attempt < 2) throw new HttpResponseError(503, "https://example.test/api");
      return "ok";
    },
    {
      retries: 3,
      sleep: async (ms) => {
        delays.push(ms);
      },
      baseDelayMs: 100,
      maxDelayMs: 1_000,
      jitterRatio: 0,
    },
  );
  assert.equal(result, "ok");
  assert.equal(attempts, 3);
  assert.deepEqual(delays, [100, 200]);
});

test("withRetry fails fast on deterministic client errors", async () => {
  let attempts = 0;
  await assert.rejects(
    () =>
      withRetry(
        async () => {
          attempts += 1;
          throw new HttpResponseError(404, "https://example.test/missing");
        },
        { sleep: async () => undefined },
      ),
    (error: unknown) => error instanceof HttpResponseError && error.status === 404,
  );
  assert.equal(attempts, 1);
});

test("circuit breaker opens after repeated failures and half-opens after cooldown", async () => {
  let nowMs = 0;
  const breaker = new CircuitBreaker("test", { failureThreshold: 2, cooldownMs: 1_000, now: () => nowMs });
  const boom = async (): Promise<string> => {
    throw new Error("boom");
  };
  await assert.rejects(() => breaker.execute(boom));
  await assert.rejects(() => breaker.execute(boom));
  assert.equal(breaker.state, "open");
  await assert.rejects(
    () => breaker.execute(async () => "never"),
    (error: unknown) => error instanceof CircuitOpenError && error.breakerName === "test",
  );
  nowMs = 1_000;
  assert.equal(breaker.state, "half-open");
  await assert.rejects(() => breaker.execute(boom));
  assert.equal(breaker.state, "open");
  nowMs = 2_000;
  assert.equal(await breaker.execute(async () => "recovered"), "recovered");
  assert.equal(breaker.state, "closed");
});

test("resilientFetch retries 5xx responses and passes client errors through untouched", async () => {
  let upstreamCalls = 0;
  const flaky: FetchLike = async () => {
    upstreamCalls += 1;
    if (upstreamCalls < 3) return new Response("boom", { status: 503 });
    return new Response("fine", { status: 200 });
  };
  const response = await resilientFetch(flaky, {
    retry: { retries: 3, sleep: async () => undefined, baseDelayMs: 1, maxDelayMs: 2, jitterRatio: 0 },
  })("https://example.test/api");
  assert.equal(response.status, 200);
  assert.equal(upstreamCalls, 3);

  let clientErrorCalls = 0;
  const notFound: FetchLike = async () => {
    clientErrorCalls += 1;
    return new Response("nope", { status: 404 });
  };
  const passthrough = await resilientFetch(notFound, { retry: { sleep: async () => undefined } })(
    "https://example.test/missing",
  );
  assert.equal(passthrough.status, 404);
  assert.equal(clientErrorCalls, 1);
});
