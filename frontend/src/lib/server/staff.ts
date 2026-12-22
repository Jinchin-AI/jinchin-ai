// The company's people as an administrator manages them: roles, access, and what happens to the work of someone who
// can no longer do it. The rules about one account live in users.ts.
import { can, roleLabel, type Role } from "../roles";
import type { Actor } from "./decisions-store";
import { newPassword } from "./password";
import { handOver, listShipments } from "./shipments-store";
import { signInvite } from "./token";
import { addClient, addUser, getUser, joined, listClients, listUsers, setClient, setAccess, setActive, setPassword, UserError, type User } from "./users";

export type Access = { role: Role; admin: boolean };
export type Member = {
  id: string;
  name: string;
  email: string;
  role: Role;
  admin: boolean;
  active: boolean;
  joined: boolean;
  lastLoginAt: string | null;
  /** A client user's company. */
  clientId: string | null;
  clientName: string | null;
  createdAt: string;
  /** Open shipments in their name. */
  open: number;
  /** Given back with a change, so one made meanwhile by someone else is not overwritten. */
  version: number;
};

function mayManage(actor: Actor): void {
  if (!can(actor, "users")) throw new UserError("Энэ үйлдлийг хийх эрхгүй байна.");
}

const openOf = async (actor: Actor) => Map.groupBy((await listShipments(actor)).filter((s) => s.status !== "released"), (s) => s.assignedTo);

export async function listMembers(actor: Actor): Promise<Member[]> {
  mayManage(actor);
  const [users, open] = await Promise.all([listUsers(actor.companyId), openOf(actor)]);
  return users.map((u) => ({ id: u.id, name: u.name, email: u.email, role: u.role, admin: u.admin, active: u.active, joined: joined(u), lastLoginAt: u.lastLoginAt, clientId: u.clientId, clientName: u.clientName, createdAt: u.createdAt, open: open.get(u.id)?.length ?? 0, version: u.sessionVersion }));
}

async function member(actor: Actor, id: string): Promise<User> {
  mayManage(actor);
  const u = await getUser(id);
  if (!u || u.companyId !== actor.companyId) throw new UserError("Хэрэглэгч олдсонгүй.");
  return u;
}

/** Nobody sees the password this makes; the link lets the person choose their own. */
export async function invite(actor: Actor, input: { name: string; email: string; role: Role; admin: boolean; /** A client user's company: one there is, or a new one. */ clientId?: string; newClient?: string }): Promise<{ user: User; token: string }> {
  mayManage(actor);
  if (input.role === "client" ? input.admin : input.role === "admin" && !input.admin) throw new UserError("Эрхээ сонгоно уу.");
  const user = await addUser(actor.companyId, { ...input, password: newPassword() });
  return { user, token: signInvite(user.id, user.sessionVersion) };
}

/** `to`: whose the open shipments become; "" leaves them without a declarant. Asked for only when there are some. */
async function successor(actor: Actor, u: User, to: string | undefined): Promise<{ id: string | null; name: string; open: number }> {
  const open = (await openOf(actor)).get(u.id)?.length ?? 0;
  if (open === 0) return { id: null, name: "", open };
  if (to === undefined) throw new UserError(`${u.name} ${open} нээлттэй ачаа хариуцаж байна. Хэнд шилжүүлэхээ сонгоно уу.`);
  if (to === "") return { id: null, name: "мэдүүлэгчгүй", open };
  const next = await getUser(to);
  if (!next || next.companyId !== actor.companyId || next.id === u.id || !next.active || !can(next, "approve")) throw new UserError("Ачааг шилжүүлэх мэдүүлэгчээ сонгоно уу.");
  return { id: next.id, name: next.name, open };
}

type Moved = { name: string; count: number } | null;
/** First the person loses the right, then the shipments move: if the second fails the dashboard still points at them. */
async function pass(actor: Actor, u: User, to: { id: string | null; name: string; open: number }): Promise<Moved> {
  if (to.open === 0) return null;
  return { name: to.name, count: await handOver(actor, u.id, to.id) };
}

export async function changeAccess(actor: Actor, id: string, access: Access, version: number, to?: string): Promise<{ name: string; from: string; to: string; moved: Moved } | null> {
  const u = await member(actor, id);
  if (id === actor.id && !access.admin) throw new UserError("Өөрийн админ эрхийг өөрөө хасах боломжгүй. Өөр админ хасна.");
  if (u.role === access.role && u.admin === access.admin) return null;
  if ((u.role === "client") !== (access.role === "client")) throw new UserError("Харилцагчийг ажилтан, ажилтныг харилцагч болгохгүй. Шинэ бүртгэл үүсгэнэ үү.");
  const next = can(access, "approve") ? null : await successor(actor, u, to);
  await setAccess(actor.companyId, id, access, version);
  return { name: u.name, from: roleLabel(u), to: roleLabel(access), moved: next && (await pass(actor, u, next)) };
}

/** A client user goes to another client company's workspace, and is signed out. */
export async function moveClient(actor: Actor, id: string, clientId: string, version: number): Promise<{ name: string; from: string | null; to: string } | null> {
  const u = await member(actor, id);
  if (u.clientId === clientId) return null;
  await setClient(actor.companyId, id, clientId, version);
  return { name: u.name, from: u.clientName, to: (await getUser(id))!.clientName ?? "" };
}

/** The client companies, with how many people of each can sign in. */
export async function clientCompanies(actor: Actor): Promise<{ id: string; name: string; people: number }[]> {
  mayManage(actor);
  const [clients, users] = await Promise.all([listClients(actor.companyId), listUsers(actor.companyId)]);
  return clients.map((c) => ({ ...c, people: users.filter((u) => u.clientId === c.id && u.active).length }));
}

export async function openClient(actor: Actor, name: string): Promise<string> {
  mayManage(actor);
  return (await addClient(actor.companyId, name)).name;
}

export async function closeAccess(actor: Actor, id: string, version: number, to?: string): Promise<{ name: string; moved: Moved }> {
  const u = await member(actor, id);
  if (id === actor.id) throw new UserError("Өөрийгөө хаах боломжгүй.");
  const next = await successor(actor, u, to);
  await setActive(actor.companyId, id, false, version);
  return { name: u.name, moved: await pass(actor, u, next) };
}

export async function openAccess(actor: Actor, id: string, version: number): Promise<string> {
  const u = await member(actor, id);
  await setActive(actor.companyId, id, true, version);
  return u.name;
}

/** The old password stops working at once; the link lets the person choose a new one. */
export async function renewLink(actor: Actor, id: string): Promise<{ name: string; token: string }> {
  const u = await member(actor, id);
  if (id === actor.id) throw new UserError("Өөрийн нууц үгээ «Тохиргоо» хэсгээс солино уу.");
  if (!u.active) throw new UserError("Эхлээд нэвтрэх эрхийг нь нээнэ үү.");
  await setPassword(actor.companyId, id, newPassword());
  const now = (await getUser(id))!;
  return { name: u.name, token: signInvite(id, now.sessionVersion) };
}
