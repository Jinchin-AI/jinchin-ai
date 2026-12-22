// Settle a code that was sent for checking.
import type { NextRequest } from "next/server";
import { currentUser } from "@/lib/server/auth";
import { DecisionError, resolveRow } from "@/lib/server/decisions-store";
import { invalid, jsonBody, signedOut } from "@/lib/server/http";

export async function PATCH(req: NextRequest, ctx: RouteContext<"/api/decisions/[id]">) {
  const u = await currentUser();
  if (!u) return signedOut();
  const { id } = await ctx.params;
  const body = (await jsonBody(req, 10_000)) as { chosen_code?: unknown; note?: unknown } | null;
  if (typeof body?.chosen_code !== "string") return invalid("Код дутуу байна.");
  const note = typeof body.note === "string" && body.note.trim() ? body.note.trim() : null;
  try {
    return Response.json(await resolveRow(u, id, body.chosen_code, note));
  } catch (e) {
    if (e instanceof DecisionError) return Response.json({ detail: e.message }, { status: e.status });
    throw e;
  }
}
