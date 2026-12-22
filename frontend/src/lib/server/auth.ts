import "server-only";
// Who is asking. Every server action and route handler that touches data goes through here.
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { can, type Permission } from "../roles";
import { COOKIE, MAX_AGE, readToken, signToken } from "./token";
import { getUser, type User } from "./users";

/** What the browser may know about the signed-in user. */
export type SessionUser = Pick<User, "id" | "name" | "email" | "role" | "companyId" | "companyName" | "clientId" | "clientName">;

/** The workspace a staff member has open (see workspaceOf in decisions-store.ts). Not a secret: the server checks it. */
export const WS_COOKIE = "jinchin_ws";

const narrow = (u: User): SessionUser => ({
  id: u.id,
  name: u.name,
  email: u.email,
  role: u.role,
  companyId: u.companyId,
  companyName: u.companyName,
  clientId: u.clientId,
  clientName: u.clientName,
});

/** The signed-in user, or null. Checks the cookie, then that the account still exists, is active and unchanged. */
export async function currentUser(): Promise<SessionUser | null> {
  const claims = readToken((await cookies()).get(COOKIE)?.value);
  if (!claims) return null;
  const u = await getUser(claims.u);
  if (!u || !u.active || u.sessionVersion !== claims.v) return null;
  return narrow(u);
}

/** For pages and server actions: the user, or a redirect to the login page. */
export async function requireUser(permission?: Permission): Promise<SessionUser> {
  const u = await currentUser();
  if (!u) redirect("/login");
  if (permission && !can(u.role, permission)) redirect("/invoice");
  return u;
}

export async function startSession(u: User): Promise<void> {
  (await cookies()).set(COOKIE, signToken({ u: u.id, c: u.companyId, r: u.role, v: u.sessionVersion }), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production" && process.env.JINCHIN_INSECURE_COOKIE !== "1",
    path: "/",
    maxAge: MAX_AGE,
  });
}

export async function endSession(): Promise<void> {
  (await cookies()).delete(COOKIE);
}
