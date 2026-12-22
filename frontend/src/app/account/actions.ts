"use server";
import { refresh } from "next/cache";
import { DEMO_PEOPLE } from "@/lib/demo";
import { requireUser, startSession } from "@/lib/server/auth";
import { changeOwnPassword, setName, UserError } from "@/lib/server/users";

export type AccountState = { error?: string; done?: string } | undefined;

const field = (f: FormData, k: string) => String(f.get(k) ?? "");

async function run(work: () => Promise<string>): Promise<AccountState> {
  try {
    const done = await work();
    refresh();
    return { done };
  } catch (e) {
    if (e instanceof UserError) return { error: e.message };
    throw e;
  }
}

export async function nameAction(_: AccountState, form: FormData): Promise<AccountState> {
  const me = await requireUser();
  return run(async () => {
    // Anyone can open the shared demo accounts, so their names stay as they are.
    if (process.env.JINCHIN_DEMO_LOGIN === "1" && DEMO_PEOPLE.some((p) => p.email === me.email)) throw new UserError("Туршилтын эрхийн нэрийг солих боломжгүй.");
    await setName(me.id, field(form, "name"));
    return "Нэр хадгалагдлаа.";
  });
}

export async function passwordAction(_: AccountState, form: FormData): Promise<AccountState> {
  const me = await requireUser();
  return run(async () => {
    const next = field(form, "next");
    if (next !== field(form, "again")) throw new UserError("Шинэ нууц үг хоёр талбарт өөр байна.");
    // A new password signs every device out; this one goes on with a fresh session.
    await startSession(await changeOwnPassword(me.id, field(form, "current"), next));
    return "Нууц үг солигдлоо. Бусад төхөөрөмжөөс гарсан.";
  });
}
