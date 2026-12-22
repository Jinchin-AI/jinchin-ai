"use server";
import { refresh } from "next/cache";
import { audit } from "@/lib/server/audit";
import { requireUser, type SessionUser } from "@/lib/server/auth";
import { addCustomer, inviteCustomer, updateCustomer } from "@/lib/server/customers-store";
import { UserError } from "@/lib/server/users";

/** typed: what was filled in, given back when it could not be saved. invite: the token of a link to pass on. */
export type CustomerState = { error?: string; done?: string; invite?: string; id?: string; typed?: Record<string, string> } | undefined;

async function run(work: (me: SessionUser) => Promise<CustomerState>): Promise<CustomerState> {
  const me = await requireUser("customers");
  try {
    const out = await work(me);
    refresh();
    return out;
  } catch (e) {
    if (e instanceof UserError) return { error: e.message };
    throw e;
  }
}

const typed = (f: FormData) => Object.fromEntries([...f].flatMap(([k, v]) => (typeof v === "string" && !k.startsWith("$") ? [[k, v]] : [])));

export async function addCustomerAction(_: CustomerState, form: FormData): Promise<CustomerState> {
  const input = typed(form);
  const out = await run(async (me) => {
    const c = await addCustomer(me, input);
    await audit(me, "customer_add", c.name, { ref: `/customers/${c.id}` });
    return { done: `${c.name} бүртгэгдлээ.`, invite: c.invite, id: c.id };
  });
  return out?.error ? { ...out, typed: input } : out;
}

export async function updateCustomerAction(_: CustomerState, form: FormData): Promise<CustomerState> {
  const input = typed(form);
  const out = await run(async (me) => {
    await audit(me, "customer", await updateCustomer(me, input.id ?? "", input), { ref: `/customers/${input.id}` });
    return { done: "Хадгаллаа." };
  });
  return out?.error ? { ...out, typed: input } : out;
}

export async function inviteCustomerAction(id: string): Promise<CustomerState> {
  return run(async (me) => {
    const { name, invite } = await inviteCustomer(me, id);
    await audit(me, "user_link", name, { ref: `/customers/${id}` });
    return { invite };
  });
}
