// The signed-in company's codes: GET lists them, POST saves approved or sent-for-checking rows.
import type { NextRequest } from "next/server";
import { currentUser, WS_COOKIE } from "@/lib/server/auth";
import { DecisionError, listRows, saveRows, workspaceOf } from "@/lib/server/decisions-store";
import { invalid, jsonBody, signedOut } from "@/lib/server/http";
import type { DecisionStatus } from "@/lib/decisions";

export async function GET(req: NextRequest) {
  const u = await currentUser();
  if (!u) return signedOut();
  const status = req.nextUrl.searchParams.get("status");
  if (status && status !== "accepted" && status !== "review" && status !== "resolved") return invalid("Буруу төлөв.");
  const limit = Number(req.nextUrl.searchParams.get("limit") ?? 200) || 200;
  const ws = await workspaceOf(u, req.cookies.get(WS_COOKIE)?.value);
  return Response.json(await listRows(u, (status as DecisionStatus | null) ?? undefined, limit, ws));
}

export async function POST(req: NextRequest) {
  const u = await currentUser();
  if (!u) return signedOut();
  const body = await jsonBody(req);
  try {
    const ws = await workspaceOf(u, req.cookies.get(WS_COOKIE)?.value);
    return Response.json({ saved: await saveRows(u, (body as { rows?: unknown } | null)?.rows, ws) });
  } catch (e) {
    if (e instanceof DecisionError) return Response.json({ detail: e.message }, { status: e.status });
    throw e;
  }
}
