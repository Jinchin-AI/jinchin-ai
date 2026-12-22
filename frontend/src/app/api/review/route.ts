// The codes to check, for the review page. GET: everything open for this person; POST: one step on one code, answered with the new state.
import { currentUser, openWorkspace } from "@/lib/server/auth";
import { audit } from "@/lib/server/audit";
import { DecisionError } from "@/lib/server/decisions-store";
import { invalid, jsonBody, refused, signedOut } from "@/lib/server/http";
import { failed } from "@/lib/server/problem";
import { askClient, escalate, markSeen, review, sendBack } from "@/lib/server/review";
import { can } from "@/lib/roles";

export async function GET() {
  const u = await currentUser();
  if (!u) return signedOut();
  if (!can(u, "queue")) return refused();
  try {
    return Response.json(await review(u, (await openWorkspace(u)).ws));
  } catch (e) {
    return failed("review list", e);
  }
}

export async function POST(req: Request) {
  const u = await currentUser();
  if (!u) return signedOut();
  if (!can(u.role, "review")) return refused();
  const body = (await jsonBody(req, 10_000)) as { step?: unknown; id?: unknown; text?: unknown; reason?: unknown; missing?: unknown } | null;
  const { step, id } = body ?? {};
  const text = typeof body?.text === "string" ? body.text : "";
  const w = { reason: body?.reason, missing: body?.missing, text };
  if (typeof id !== "string") return invalid("Бараа дутуу байна.");
  try {
    if (step === "ask") await askClient(u, id, text);
    else if (step === "escalate") await audit(u, "escalate", await escalate(u, id, w));
    else if (step === "return") await audit(u, "return", await sendBack(u, id, w));
    else if (step === "seen") await markSeen(u, id);
    else return invalid("Буруу үйлдэл.");
    return Response.json(await review(u, (await openWorkspace(u)).ws));
  } catch (e) {
    if (e instanceof DecisionError) return Response.json({ detail: e.message }, { status: e.status });
    return failed(`review ${String(step)}`, e);
  }
}
