// Settle a code that was sent for checking.
import type { NextRequest } from "next/server";
import { currentUser } from "@/lib/server/auth";
import { DecisionError } from "@/lib/server/decisions-store";
import { invalid, jsonBody, refused, signedOut } from "@/lib/server/http";
import { failed } from "@/lib/server/problem";
import { CHANGE_REASON } from "@/lib/review-reasons";
import { formatNatCode } from "@/lib/hs";
import { can } from "@/lib/roles";
import { audit } from "@/lib/server/audit";
import { settle } from "@/lib/server/review";

export async function PATCH(req: NextRequest, ctx: RouteContext<"/api/decisions/[id]">) {
  const u = await currentUser();
  if (!u) return signedOut();
  if (!can(u.role, "review")) return refused();
  const { id } = await ctx.params;
  const body = (await jsonBody(req, 10_000)) as { chosen_code?: unknown; nat_code?: unknown; note?: unknown; why?: unknown } | null;
  if (typeof body?.chosen_code !== "string") return invalid("Код дутуу байна.");
  if (body.nat_code != null && typeof body.nat_code !== "string") return invalid("8 оронтой код буруу байна.");
  const note = typeof body.note === "string" && body.note.trim() ? body.note.trim() : null;
  try {
    const done = await settle(u, id, body.chosen_code, note, body.nat_code ?? null, body.why);
    const why = done.change_reason ? ` (${CHANGE_REASON[done.change_reason]})` : "";
    await audit(u, "resolve", `${done.description.slice(0, 160)}${why}`, { from: done.changed_from && formatNatCode(done.changed_from), to: formatNatCode(done.nat_code ?? done.chosen_code) });
    return Response.json(done);
  } catch (e) {
    if (e instanceof DecisionError) return Response.json({ detail: e.message }, { status: e.status });
    return failed("settling a code", e);
  }
}
