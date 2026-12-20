import "server-only";
import { InsufficientDataError } from "@/lib/analysis";
import { ToobitError } from "@/lib/toobit/rest";

export function jsonError(message: string, status: number, code?: string) {
  return Response.json({ error: message, code }, { status });
}

/** Maps any thrown error to an honest JSON error response. */
export function errorResponse(err: unknown) {
  if (err instanceof ToobitError) return jsonError(err.message, err.status >= 400 ? err.status : 502, err.code);
  if (err instanceof InsufficientDataError) return jsonError(err.message, 422, "INSUFFICIENT_DATA");
  console.error("[api] unexpected error", err);
  return jsonError("خطای داخلی سرور", 500, "INTERNAL");
}

export function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  return String(err);
}
