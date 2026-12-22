"use server";
import { refresh } from "next/cache";
import { isRole, roleLabel } from "@/lib/roles";
import { audit } from "@/lib/server/audit";
import { requireUser, type SessionUser } from "@/lib/server/auth";
import { changeAccess, closeAccess, invite, moveClient, openAccess, openClient, renewLink, type Access } from "@/lib/server/staff";
import { UserError } from "@/lib/server/users";

/** invite: the token of a link with which the person chooses their own password. The administrator passes the link on. */
export type UserState = { error?: string; done?: string; invite?: string; typed?: { name: string; email: string; client: string; newClient: string } } | undefined;

// Who may do what, and what must stay true of the company, is decided in staff.ts and users.ts.
async function run(work: (me: SessionUser) => Promise<UserState>): Promise<UserState> {
  const me = await requireUser("users");
  try {
    const out = await work(me);
    refresh();
    return out;
  } catch (e) {
    if (e instanceof UserError) return { error: e.message };
    throw e;
  }
}

const field = (f: FormData, k: string) => String(f.get(k) ?? "");

export async function inviteAction(_: UserState, form: FormData): Promise<UserState> {
  const typed = { name: field(form, "name"), email: field(form, "email"), client: field(form, "client"), newClient: field(form, "newClient") };
  const out = await run(async (me) => {
    const role = field(form, "role");
    if (!isRole(role)) return { error: "Эрхээ сонгоно уу." };
    const { user, token } = await invite(me, { name: typed.name, email: typed.email, ...(role !== "client" ? {} : typed.client === "new" ? { newClient: typed.newClient } : { clientId: typed.client }), role, admin: role === "admin" || (role !== "client" && form.get("admin") === "on") });
    await audit(me, "user_add", user.name, { to: roleLabel(user) });
    return { done: `${user.name} нэмэгдлээ.`, invite: token };
  });
  return out?.error ? { ...out, typed } : out;
}

/** A new client company, before anyone from it is invited. */
export async function addClientAction(_: UserState, form: FormData): Promise<UserState> {
  return run(async (me) => {
    const name = await openClient(me, field(form, "name"));
    await audit(me, "client_add", name);
    return { done: `${name} нэмэгдлээ.` };
  });
}

/** Puts a client user in another client company. */
export async function moveClientAction(id: string, clientId: string, version: number): Promise<UserState> {
  return run(async (me) => {
    const did = await moveClient(me, id, String(clientId), Number(version));
    if (!did) return { done: "Өөрчлөлт алга." };
    await audit(me, "user_client", did.name, { from: did.from ?? undefined, to: did.to });
    return { done: `${did.to} компанид шилжлээ.` };
  });
}

type Moved = Awaited<ReturnType<typeof closeAccess>>["moved"];
async function logMove(me: SessionUser, from: string, moved: Moved): Promise<string> {
  if (!moved) return "";
  await audit(me, "handover", `${moved.count} ачаа`, { from, to: moved.name });
  return ` ${moved.count} ачаа: ${moved.name}.`;
}

/** `to`: who takes over the person's open shipments, when they will no longer be able to work on them. */
export async function accessAction(id: string, access: Access, version: number, to?: string): Promise<UserState> {
  return run(async (me) => {
    if (!isRole(access?.role) || typeof access.admin !== "boolean") return { error: "Эрх буруу байна." };
    const did = await changeAccess(me, id, { role: access.role, admin: access.admin }, Number(version), to);
    if (!did) return { done: "Өөрчлөлт алга." };
    await audit(me, "user_role", did.name, { from: did.from, to: did.to });
    return { done: `Эрх солигдлоо.${await logMove(me, did.name, did.moved)}` };
  });
}

export async function closeAction(id: string, version: number, to?: string): Promise<UserState> {
  return run(async (me) => {
    const { name, moved } = await closeAccess(me, id, Number(version), to);
    await audit(me, "user_off", name);
    return { done: `Нэвтрэх эрх хаагдлаа.${await logMove(me, name, moved)}` };
  });
}

export async function openAction(id: string, version: number): Promise<UserState> {
  return run(async (me) => {
    await audit(me, "user_on", await openAccess(me, id, Number(version)));
    return { done: "Нэвтрэх эрх нээгдлээ." };
  });
}

export async function linkAction(id: string): Promise<UserState> {
  return run(async (me) => {
    const { name, token } = await renewLink(me, id);
    await audit(me, "user_link", name);
    return { done: "Холбоос үүслээ. Хуучин нууц үг, холбоос хүчингүй болсон.", invite: token };
  });
}
