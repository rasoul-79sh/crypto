import "server-only";
import { serverConfig } from "@/lib/config";
import { RateLimiter, type Priority } from "./rate-limiter";

/** Error raised for any failed call to Toobit. Never swallowed into fake data. */
export class ToobitError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
  ) {
    super(message);
    this.name = "ToobitError";
  }
}

// One limiter per server process, shared by every route.
const globalForLimiter = globalThis as unknown as { __toobitLimiter?: RateLimiter };
const limiter =
  globalForLimiter.__toobitLimiter ??
  (globalForLimiter.__toobitLimiter = new RateLimiter(
    serverConfig.maxRequestsPerSecond,
    serverConfig.maxConcurrent,
  ));

type Query = Record<string, string | number | undefined>;

/**
 * GET a *public* Toobit endpoint. Public market data does not require the API
 * key, so no credentials are attached here; they stay unused on the server.
 * Order placement endpoints are intentionally not implemented anywhere.
 */
export async function toobitPublicGet<T>(
  path: string,
  query: Query = {},
  priority: Priority = "high",
): Promise<T> {
  const url = new URL(path, serverConfig.restBase);
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined) url.searchParams.set(key, String(value));
  }

  return limiter.schedule(async () => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), serverConfig.requestTimeoutMs);
    let res: Response;
    try {
      res = await fetch(url, {
        signal: controller.signal,
        cache: "no-store",
        headers: { Accept: "application/json" },
      });
    } catch (err) {
      const reason = err instanceof Error && err.name === "AbortError" ? "timeout" : String(err);
      throw new ToobitError(`اتصال به Toobit برقرار نشد (${reason})`, 502, "NETWORK");
    } finally {
      clearTimeout(timeout);
    }

    const text = await res.text();
    let body: unknown;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      throw new ToobitError(`پاسخ نامعتبر از Toobit (HTTP ${res.status})`, 502, "BAD_JSON");
    }

    if (res.status === 429 || res.status === 418) {
      throw new ToobitError("محدودیت درخواست Toobit فعال شد؛ کمی بعد دوباره تلاش کنید.", 429, "RATE_LIMIT");
    }
    // Toobit errors look like { code: -1121, msg: "Invalid symbol." }
    if (body && typeof body === "object" && !Array.isArray(body)) {
      const b = body as { code?: number | string; msg?: string };
      if (b.code !== undefined && b.msg && Number(b.code) !== 200 && Number(b.code) !== 0) {
        throw new ToobitError(`Toobit: ${b.msg}`, res.ok ? 400 : res.status, String(b.code));
      }
    }
    if (!res.ok) {
      throw new ToobitError(`Toobit HTTP ${res.status}`, res.status);
    }
    return body as T;
  }, priority);
}
