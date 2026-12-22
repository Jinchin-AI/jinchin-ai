// The signed-in company's codes: GET lists them, POST saves approved or sent-for-checking rows.
import type { NextRequest } from "next/server";
import { currentUser, openWorkspace } from "@/lib/server/auth";
import { DecisionError, listRows, saveRows } from "@/lib/server/decisions-store";
import { invalid, jsonBody, refused, signedOut } from "@/lib/server/http";
import { failed } from "@/lib/server/problem";
import type { DecisionStatus } from "@/lib/decisions";
import { can } from "@/lib/roles";
import { audit } from "@/lib/server/audit";

export async function GET(req: NextRequest) {
  const u = await currentUser();
  if (!u) return signedOut();
  if (!can(u.role, "history")) return refused();
  const status = req.nextUrl.searchParams.get("status");
  if (status && status !== "accepted" && status !== "review" && status !== "resolved") return invalid("Буруу төлөв.");
  const limit = Number(req.nextUrl.searchParams.get("limit") ?? 200) || 200;
  try {
    return Response.json(await listRows(u, (status as DecisionStatus | null) ?? undefined, limit, (await openWorkspace(u)).ws));
  } catch (e) {
    return failed("code list", e);
  }
}

/** "Leather bag ба өөр 2": which goods, for the action log. */
function products(body: unknown, saved: number): string {
  const first = (body as { rows: { description?: unknown }[] }).rows[0]?.description;
  return `${String(first ?? "").trim().slice(0, 160)}${saved > 1 ? ` ба өөр ${saved - 1}` : ""}`;
}

export async function POST(req: NextRequest) {
  const u = await currentUser();
  if (!u) return signedOut();
  if (!can(u.role, "classify")) return refused();
  const body = await jsonBody(req);
  try {
    const saved = await saveRows(u, (body as { rows?: unknown } | null)?.rows, (await openWorkspace(u)).ws);
    if (saved > 0) await audit(u, "codes", products(body, saved));
    return Response.json({ saved });
  } catch (e) {
    if (e instanceof DecisionError) return Response.json({ detail: e.message }, { status: e.status });
    return failed("saving codes", e);
  }
}
