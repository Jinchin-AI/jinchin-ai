// Who is signed in, for client components that adapt to the role.
import { currentUser, openWorkspace } from "@/lib/server/auth";
import { signedOut } from "@/lib/server/http";

export async function GET() {
  const u = await currentUser();
  if (!u) return signedOut();
  // The open workspace, named, so a page can say whose work it is.
  const { ws, name } = await openWorkspace(u);
  return Response.json({ id: u.id, name: u.name, role: u.role, admin: u.admin, companyName: u.companyName, clientName: u.clientName, workspace: { kind: ws.kind, name } });
}
