// The company's memory: the latest approved code for each description approved before.
import { currentUser } from "@/lib/server/auth";
import { memoryRows } from "@/lib/server/decisions-store";
import { signedOut } from "@/lib/server/http";

export async function GET() {
  const u = await currentUser();
  if (!u) return signedOut();
  return Response.json(await memoryRows(u));
}
