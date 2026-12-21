import "server-only";

/**
 * Token-bucket limiter with a concurrency cap. Every outgoing Toobit request
 * goes through `schedule`, so a burst (e.g. scanning 100 symbols) is spread out.
 */
export class RateLimiter {
  private tokens: number;
  private lastRefill = Date.now();
  private running = 0;
  /** High priority (market lists, a coin's chart, alerts) always runs before bulk scans. */
  private readonly queue: Array<() => void> = [];
  private readonly lowQueue: Array<() => void> = [];
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly ratePerSecond: number,
    private readonly maxConcurrent: number,
  ) {
    this.tokens = ratePerSecond;
  }

  schedule<T>(task: () => Promise<T>, priority: "high" | "low" = "high"): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      (priority === "low" ? this.lowQueue : this.queue).push(() => {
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
    const pending = () => this.queue.length + this.lowQueue.length;
    while (pending() > 0 && this.running < this.maxConcurrent && this.tokens >= 1) {
      this.tokens -= 1;
      (this.queue.length > 0 ? this.queue : this.lowQueue).shift()!();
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
