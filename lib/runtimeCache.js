// Bounded in-memory TTL + singleflight cache for hot Supabase reads.
// ponytail: single-process cache (per-instance on serverless); upgrade to Redis if multi-region strict invalidation is needed.

const MAX_ENTRIES = 200;
const cache = new Map();
const inflight = new Map();

export async function cached(key, ttlMs, loader) {
  const now = Date.now();
  const hit = cache.get(key);
  if (hit && hit.expiresAt > now) {
    return hit.value;
  }
  if (inflight.has(key)) {
    return inflight.get(key);
  }
  const promise = Promise.resolve()
    .then(loader)
    .then(value => {
      if (cache.size >= MAX_ENTRIES) {
        const oldestKey = cache.keys().next().value;
        if (oldestKey !== undefined) cache.delete(oldestKey);
      }
      cache.set(key, { value, expiresAt: Date.now() + ttlMs });
      return value;
    })
    .finally(() => {
      inflight.delete(key);
    });
  inflight.set(key, promise);
  return promise;
}

export function invalidateCache(prefix = "") {
  if (!prefix) {
    cache.clear();
    return;
  }
  for (const key of cache.keys()) {
    if (key.startsWith(prefix)) cache.delete(key);
  }
}

export function getCacheStats() {
  return { entries: cache.size, inflight: inflight.size };
}
