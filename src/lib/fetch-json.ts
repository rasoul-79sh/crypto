import type { ApiError } from "./types";

const isAbort = (err: unknown, signal?: AbortSignal) =>
  signal?.aborted || (err instanceof DOMException && err.name === "AbortError");

/**
 * Fetch helper for our own API that surfaces the server's error message.
 * iPhone Safari drops idle connections and then fails the next request ("Load failed"),
 * so a request that never reached the server is tried again before it counts as an error.
 */
export async function fetchJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    let res: Response;
    let body: T | ApiError | null;
    try {
      res = await fetch(url, { signal, cache: "no-store" });
      const text = await res.text();
      try {
        body = JSON.parse(text) as T | ApiError;
      } catch {
        body = null;
      }
    } catch (err) {
      if (isAbort(err, signal)) throw new DOMException("Aborted", "AbortError");
      if (attempt < 2) {
        await new Promise((r) => setTimeout(r, 600 * (attempt + 1)));
        if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
        continue;
      }
      throw new Error("ارتباط با سرور برنامه برقرار نشد.");
    }
    if (!res.ok) {
      const msg = body && typeof body === "object" && "error" in body ? body.error : `HTTP ${res.status}`;
      throw new Error(msg);
    }
    if (body === null) throw new Error("پاسخ سرور برنامه ناقص بود.");
    return body as T;
  }
}
