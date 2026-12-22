import "server-only";

/**
 * Server-side configuration. This module imports `server-only`, so any
 * accidental import from a client component fails the build — the secret
 * keys can never reach the browser bundle.
 */
export const serverConfig = {
  restBase: process.env.TOOBIT_REST_BASE?.replace(/\/$/, "") || "https://api.toobit.com",
  /** Reserved for authenticated endpoints. Not needed for public market data. */
  apiKey: process.env.TOOBIT_API_KEY ?? "",
  secretKey: process.env.TOOBIT_SECRET_KEY ?? "",
  requestTimeoutMs: 10_000,
  /** Requests per second we allow ourselves (Toobit allows far more). */
  maxRequestsPerSecond: 15,
  maxConcurrent: 6,
} as const;
