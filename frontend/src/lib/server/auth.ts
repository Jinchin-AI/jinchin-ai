import "server-only";
// Who is asking. Every server action and route handler that touches data goes through here.
import { io } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { can, homeOf, type Permission } from "../roles";
import { COOKIE, MAX_AGE, readToken, signToken } from "./token";
import { getUser, type User } from "./users";

/** What the browser may know about the signed-in user. */
export type SessionUser = Pick<User, "id" | "name" | "email" | "role" | "admin" | "companyId" | "companyName">;

const narrow = (u: User): SessionUser => ({
  id: u.id,
  name: u.name,
  email: u.email,
  role: u.role,
  admin: u.admin,
  companyId: u.companyId,
  companyName: u.companyName,
});

/** The signed-in user, or null. Checks the cookie, then that the account still exists, is active and unchanged. */
export async function currentUser(): Promise<SessionUser | null> {
  const token = (await cookies()).get(COOKIE)?.value;
  // Whether a session has expired depends on the clock, so it is never part of a page prepared in advance.
  await io();
  const claims = readToken(token);
  if (!claims) return null;
  const u = await getUser(claims.u, claims.v);
  if (!u || !u.active || u.sessionVersion !== claims.v) return null;
  return narrow(u);
}

/** For pages and server actions: the user, or a redirect to the login page. */
export async function requireUser(permission?: Permission): Promise<SessionUser> {
  const u = await currentUser();
  if (!u) redirect("/login");
  if (permission && !can(u, permission)) redirect(homeOf(u.role));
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
