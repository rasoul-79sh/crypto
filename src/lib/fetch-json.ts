import type { ApiError } from "./types";

/** Fetch helper for our own API that surfaces the server's error message. */
export async function fetchJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, { signal, cache: "no-store" });
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") throw err;
    throw new Error("ارتباط با سرور برنامه برقرار نشد.");
  }
  const body = (await res.json().catch(() => null)) as T | ApiError | null;
  if (!res.ok) {
    const msg = body && typeof body === "object" && "error" in body ? body.error : `HTTP ${res.status}`;
    throw new Error(msg);
  }
  return body as T;
}
