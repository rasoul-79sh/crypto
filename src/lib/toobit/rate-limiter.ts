import "server-only";

export type Priority = "high" | "normal" | "low";

/**
 * Token-bucket limiter with a concurrency cap. Every outgoing Toobit request
 * goes through `schedule`, so a burst (e.g. scanning 100 symbols) is spread out.
 */
export class RateLimiter {
  private tokens: number;
  private lastRefill = Date.now();
  private running = 0;
  /**
   * high = market lists, a coin's chart, alerts; normal = bulk scan of the timeframe
   * the user is looking at; low = the other bulk scans.
   */
  private readonly queues: Record<Priority, Array<() => void>> = { high: [], normal: [], low: [] };
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly ratePerSecond: number,
    private readonly maxConcurrent: number,
  ) {
    this.tokens = ratePerSecond;
  }

  schedule<T>(task: () => Promise<T>, priority: Priority = "high"): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      this.queues[priority].push(() => {
        this.running++;
        task()
          .then(resolve, reject)
          .finally(() => {
            this.running--;
            this.drain();
          });
      });
      this.drain();
    });
  }

  private refill() {
    const now = Date.now();
    const elapsed = (now - this.lastRefill) / 1000;
    this.tokens = Math.min(this.ratePerSecond, this.tokens + elapsed * this.ratePerSecond);
    this.lastRefill = now;
  }

  private drain() {
    this.refill();
    const { high, normal, low } = this.queues;
    const pending = () => high.length + normal.length + low.length;
    while (pending() > 0 && this.running < this.maxConcurrent && this.tokens >= 1) {
      this.tokens -= 1;
      (high.shift() ?? normal.shift() ?? low.shift())!();
    }
    if (pending() > 0 && this.running < this.maxConcurrent && !this.timer) {
      const waitMs = Math.ceil(((1 - this.tokens) / this.ratePerSecond) * 1000);
      this.timer = setTimeout(() => {
        this.timer = null;
        this.drain();
      }, Math.max(waitMs, 10));
    }
  }
}
