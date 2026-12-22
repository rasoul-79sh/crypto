/**
 * Small in-memory TTL cache with in-flight de-duplication. Concurrent callers
 * asking for the same key share one upstream request, which keeps us far
 * below Toobit's rate limits.
 */
interface Entry<T> {
  value: T;
  expiresAt: number;
}

export class TtlCache<T> {
  private readonly store = new Map<string, Entry<T>>();
  private readonly inflight = new Map<string, Promise<T>>();

  constructor(private readonly maxEntries = 2_000) {}

  get(key: string): T | undefined {
    const entry = this.store.get(key);
    if (!entry) return undefined;
    if (entry.expiresAt <= Date.now()) {
      this.store.delete(key);
      return undefined;
    }
    return entry.value;
  }

  set(key: string, value: T, ttlMs: number): void {
    if (this.store.size >= this.maxEntries) {
      // First drop everything that already expired, so memory stays bounded by live entries.
      const now = Date.now();
      for (const [k, e] of this.store) if (e.expiresAt <= now) this.store.delete(k);
    }
    if (this.store.size >= this.maxEntries) {
      const oldest = this.store.keys().next().value;
      if (oldest !== undefined) this.store.delete(oldest);
    }
    this.store.set(key, { value, expiresAt: Date.now() + ttlMs });
  }

  /** Returns the cached value, or runs `loader` once and caches its result. */
  async getOrLoad(key: string, loader: () => Promise<{ value: T; ttlMs: number }>): Promise<T> {
    const hit = this.get(key);
    if (hit !== undefined) return hit;
    const pending = this.inflight.get(key);
    if (pending) return pending;

    const promise = loader()
      .then(({ value, ttlMs }) => {
        if (ttlMs > 0) this.set(key, value, ttlMs);
        return value;
      })
      .finally(() => this.inflight.delete(key));
    this.inflight.set(key, promise);
    return promise;
  }
}
