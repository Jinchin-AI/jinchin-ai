"use server";
import { refresh } from "next/cache";
import { requireUser } from "@/lib/server/auth";
import { newPassword } from "@/lib/server/password";
import { addClient, addUser, setActive, setPassword, setRole, UserError } from "@/lib/server/users";
import { isRole } from "@/lib/roles";

/** password: shown once to the admin, who hands it over; it is never stored in plain text. */
export type UserState = { error?: string; done?: string; password?: string; email?: string } | undefined;

const field = (f: FormData, k: string) => String(f.get(k) ?? "");

async function run(work: (companyId: string, selfId: string) => Promise<UserState>): Promise<UserState> {
  const admin = await requireUser("users");
  try {
    const out = await work(admin.companyId, admin.id);
    refresh();
    return out;
  } catch (e) {
    if (e instanceof UserError) return { error: e.message };
    throw e;
  }
}

export async function addUserAction(_: UserState, form: FormData): Promise<UserState> {
  return run(async (companyId) => {
    const role = field(form, "role");
    if (!isRole(role)) return { error: "Эрхээ сонгоно уу." };
    // A client user joins a client company's workspace: one chosen from the list, or a new one named here.
    const pick = field(form, "client");
    const clientId = role !== "client" ? null : pick === "new" ? (await addClient(companyId, field(form, "newClient"))).id : pick;
    const password = newPassword();
    const u = await addUser(companyId, { name: field(form, "name"), email: field(form, "email"), role, password, clientId });
    return { done: `${u.name} нэмэгдлээ.`, password, email: u.email };
  });
}

/** A new client company: a new workspace for its people and for the declarants who serve it. */
export async function addClientAction(_: UserState, form: FormData): Promise<UserState> {
  return run(async (companyId) => {
    const c = await addClient(companyId, field(form, "name"));
    return { done: `${c.name} нэмэгдлээ.` };
  });
}

export async function setRoleAction(userId: string, role: string): Promise<UserState> {
  return run(async (companyId) => {
    if (!isRole(role)) return { error: "Эрх буруу байна." };
    await setRole(companyId, userId, role);
    return { done: "Эрх солигдлоо." };
  });
}

export async function setActiveAction(userId: string, active: boolean): Promise<UserState> {
  return run(async (companyId, selfId) => {
    if (userId === selfId && !active) return { error: "Өөрийгөө хаах боломжгүй." };
    await setActive(companyId, userId, active);
    return { done: active ? "Нэвтрэх эрх нээгдлээ." : "Нэвтрэх эрх хаагдлаа." };
  });
}

export async function resetPasswordAction(userId: string): Promise<UserState> {
  return run(async (companyId) => {
    const password = newPassword();
    await setPassword(companyId, userId, password);
    return { done: "Шинэ нууц үг үүслээ.", password };
  });
}
