import "server-only";
// Who is asking. Every server action and route handler that touches data goes through here.
import { io } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { can, homeOf, type Permission } from "../roles";
import { workspaceOf, type Workspace } from "./decisions-store";
import { COOKIE, MAX_AGE, readToken, signToken } from "./token";
import { getUser, type User, listClients } from "./users";
import { OWN_WORK } from "../roles";

/** What the browser may know about the signed-in user. */
export type SessionUser = Pick<User, "id" | "name" | "email" | "role" | "admin" | "companyId" | "companyName" | "clientId" | "clientName">;

/** The workspace a staff member has open (see workspaceOf in decisions-store.ts). Not a secret: the server checks it. */
export const WS_COOKIE = "jinchin_ws";

const narrow = (u: User): SessionUser => ({
  id: u.id,
  name: u.name,
  email: u.email,
  role: u.role,
  admin: u.admin,
  companyId: u.companyId,
  companyName: u.companyName,
  clientId: u.clientId,
  clientName: u.clientName,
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

/** The workspace that is open now. Every list of staff shows that one; a client user has only their own. */
export async function openWorkspace(u: SessionUser): Promise<{ ws: Workspace; /** Shown above the lists; null while every client is shown, and for client users, whose workspace never changes. */ name: string | null }> {
  const ws = await workspaceOf(u, (await cookies()).get(WS_COOKIE)?.value);
  if (u.role === "client" || ws.kind === "all") return { ws, name: null };
  return { ws, name: ws.kind === "own" ? OWN_WORK : ((await listClients(u.companyId)).find((c) => c.id === ws.id)?.name ?? null) };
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
