// Contextualized error tracking: every server-side failure is captured with its
// request ID, route, and stack, alongside a rolling breadcrumb trail of recent
// requests so an agent (or rider) can trace a failure back to the code path
// that produced it. Inspect live state at GET /api/debug/errors.

export type CapturedError = {
  at: string;
  requestId: string | null;
  route: string | null;
  name: string;
  message: string;
  stack: string | null;
};

export type RequestBreadcrumb = {
  at: string;
  requestId: string;
  method: string;
  route: string;
  status: number;
  durationMs: number;
};

const MAX_ERRORS = 50;
const MAX_BREADCRUMBS = 100;

const errors: CapturedError[] = [];
const breadcrumbs: RequestBreadcrumb[] = [];

export function captureError(input: { error: unknown; requestId?: string | null; route?: string | null }) {
  const error = input.error;
  errors.push({
    at: new Date().toISOString(),
    requestId: input.requestId ?? null,
    route: input.route ?? null,
    name: error instanceof Error ? error.name : "UnknownError",
    message: error instanceof Error ? error.message : String(error),
    stack: error instanceof Error ? (error.stack ?? null) : null,
  });
  if (errors.length > MAX_ERRORS) errors.splice(0, errors.length - MAX_ERRORS);
}

export function recordBreadcrumb(breadcrumb: RequestBreadcrumb) {
  breadcrumbs.push(breadcrumb);
  if (breadcrumbs.length > MAX_BREADCRUMBS) breadcrumbs.splice(0, breadcrumbs.length - MAX_BREADCRUMBS);
}

export function recentErrors(limit = 20): CapturedError[] {
  return errors.slice(-limit).reverse();
}

export function recentBreadcrumbs(limit = 50): RequestBreadcrumb[] {
  return breadcrumbs.slice(-limit).reverse();
}

export function errorCountSince(windowMs: number, now = Date.now()): number {
  const cutoff = now - windowMs;
  return errors.filter((error) => {
    const at = Date.parse(error.at);
    return Number.isFinite(at) && at >= cutoff;
  }).length;
}

export function resetErrorTrackerForTests() {
  errors.length = 0;
  breadcrumbs.length = 0;
}
