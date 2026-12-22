// Who is signed in, for client components that adapt to the role.
import { currentUser } from "@/lib/server/auth";
import { signedOut } from "@/lib/server/http";

export async function GET() {
  const u = await currentUser();
  if (!u) return signedOut();
  return Response.json({ id: u.id, name: u.name, role: u.role, admin: u.admin, companyName: u.companyName });
}
