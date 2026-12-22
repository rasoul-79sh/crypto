import type { NextRequest } from "next/server";
import { isCategoryId, type PriceAlert } from "@/lib/alerts-core";
import { alertsStore } from "@/lib/alerts-store";
import { errorResponse, jsonError } from "@/lib/api-response";

type Ctx = { params: Promise<{ id: string }> };

/** PATCH /api/alerts/:id — change category or note. */
export async function PATCH(req: NextRequest, ctx: Ctx) {
  const { id } = await ctx.params;
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return jsonError("درخواست نامعتبر است.", 400);
  const patch: Partial<Pick<PriceAlert, "category" | "note">> = {};
  if (body.category !== undefined) {
    if (!isCategoryId(body.category)) return jsonError("دسته نامعتبر است.", 400);
    patch.category = body.category;
  }
  if (typeof body.note === "string") patch.note = body.note.trim().slice(0, 200);
  try {
    const updated = await alertsStore.update(id, patch);
    if (!updated) return jsonError("هشدار پیدا نشد.", 404);
    return Response.json(updated, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return errorResponse(err);
  }
}

/** DELETE /api/alerts/:id */
export async function DELETE(_req: NextRequest, ctx: Ctx) {
  const { id } = await ctx.params;
  try {
    const removed = await alertsStore.remove(id);
    if (!removed) return jsonError("هشدار پیدا نشد.", 404);
    return Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return errorResponse(err);
  }
}
