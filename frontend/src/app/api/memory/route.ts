// The company's memory: the latest approved code for each description approved before (a client's: their own).
import { currentUser } from "@/lib/server/auth";
import { memoryRows } from "@/lib/server/decisions-store";
import { refused, signedOut } from "@/lib/server/http";
import { can } from "@/lib/roles";

export async function GET() {
  const u = await currentUser();
  if (!u) return signedOut();
  if (!can(u.role, "classify")) return refused();
  return Response.json(await memoryRows(u));
}
