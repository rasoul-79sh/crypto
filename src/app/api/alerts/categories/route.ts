import type { NextRequest } from "next/server";
import { isCategoryId } from "@/lib/alerts-core";
import { alertsStore } from "@/lib/alerts-store";
import { errorResponse, jsonError } from "@/lib/api-response";

/** PUT /api/alerts/categories  { id, name } — rename a category. */
export async function PUT(req: NextRequest) {
  const body = (await req.json().catch(() => null)) as { id?: unknown; name?: unknown } | null;
  const name = typeof body?.name === "string" ? body.name.trim().slice(0, 40) : "";
  if (!isCategoryId(body?.id)) return jsonError("دسته نامعتبر است.", 400);
  if (!name) return jsonError("نام دسته خالی است.", 400);
  try {
    const categories = await alertsStore.renameCategory(body.id, name);
    return Response.json({ categories }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return errorResponse(err);
  }
}
