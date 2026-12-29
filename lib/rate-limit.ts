/**
 * Small in-memory fixed-window rate limiter for login endpoints.
 *
 * NOTE: this is intentionally dependency-free so it works on any host (including
 * serverless without a shared store). For multi-instance production deployments,
 * back this with Redis (e.g. upstash) so the counters are shared across nodes.
 */

type Bucket = { count: number; resetAt: number };

const buckets = new Map<string, Bucket>();

export function rateLimit(
  key: string,
  maxAttempts: number,
  windowMs: number,
): { allowed: boolean; retryAfterMs: number; remaining: number } {
  const now = Date.now();
  const entry = buckets.get(key);
  if (!entry || entry.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, retryAfterMs: 0, remaining: maxAttempts - 1 };
  }
  entry.count += 1;
  if (entry.count > maxAttempts) {
    return { allowed: false, retryAfterMs: entry.resetAt - now, remaining: 0 };
  }
  return { allowed: true, retryAfterMs: 0, remaining: maxAttempts - entry.count };
}

export function resetRateLimit(key: string): void {
  buckets.delete(key);
}
