// Who is signed in, for client components that adapt to the role.
import type { NextRequest } from "next/server";
import { currentUser, WS_COOKIE } from "@/lib/server/auth";
import { workspaceOf } from "@/lib/server/decisions-store";
import { listClients } from "@/lib/server/users";
import { signedOut } from "@/lib/server/http";

export async function GET(req: NextRequest) {
  const u = await currentUser();
  if (!u) return signedOut();
  // The open workspace, named, so a page can say whose work it is.
  const ws = await workspaceOf(u, req.cookies.get(WS_COOKIE)?.value);
  const name = ws.kind === "client" ? ((await listClients(u.companyId)).find((c) => c.id === ws.id)?.name ?? null) : null;
  return Response.json({ id: u.id, name: u.name, role: u.role, companyName: u.companyName, clientName: u.clientName, workspace: { kind: ws.kind, name } });
}
