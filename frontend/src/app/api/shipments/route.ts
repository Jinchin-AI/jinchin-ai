// Registers the invoice on screen as a shipment of the company, or updates it.
import { currentUser, openWorkspace } from "@/lib/server/auth";
import { can } from "@/lib/roles";
import { audit } from "@/lib/server/audit";
import { DecisionError } from "@/lib/server/decisions-store";
import { jsonBody, refused, signedOut } from "@/lib/server/http";
import { failed } from "@/lib/server/problem";
import { putShipment, shipmentChoices } from "@/lib/server/shipments-store";

/** What an invoice can be saved to: the open shipments this person works on, and the clients. */
export async function GET(req: Request) {
  const u = await currentUser();
  if (!u) return signedOut();
  if (!can(u.role, "approve")) return refused();
  return Response.json(await shipmentChoices(u, (await openWorkspace(u)).ws, new URL(req.url).searchParams.get("into")));
}

export async function POST(req: Request) {
  const u = await currentUser();
  if (!u) return signedOut();
  const body = (await jsonBody(req)) as { name?: unknown; id?: unknown } | null;
  try {
    const created = await putShipment(u, body, (await openWorkspace(u)).ws);
    if (created) await audit(u, "shipment", String(body?.name), typeof body?.id === "string" ? { ref: `/shipments/${body.id}` } : {});
    return Response.json({ created });
  } catch (e) {
    if (e instanceof DecisionError) return Response.json({ detail: e.message }, { status: e.status });
    return failed("shipment save", e);
  }
}
