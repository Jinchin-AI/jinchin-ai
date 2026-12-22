"use server";
import { redirect } from "next/navigation";
import type { FormState } from "@/app/login/actions";
import { homeOf } from "@/lib/roles";
import { startSession } from "@/lib/server/auth";
import { invited } from "@/lib/server/invite";
import { getUser, recordLogin, setPassword, UserError } from "@/lib/server/users";

export async function acceptInvite(_: FormState, form: FormData): Promise<FormState> {
  const u = await invited(String(form.get("t") ?? ""));
  if (!u) return { error: "Холбоосны хугацаа дууссан эсвэл ашиглагдсан байна. Урьсан компаниасаа шинэ холбоос аваарай." };
  try {
    await setPassword(u.companyId, u.id, String(form.get("password") ?? ""));
  } catch (e) {
    if (e instanceof UserError) return { error: e.message };
    throw e;
  }
  await recordLogin(u.id);
  await startSession((await getUser(u.id))!);
  redirect(homeOf(u.role));
}
