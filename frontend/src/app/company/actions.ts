"use server";
import { refresh } from "next/cache";
import { DEMO_LOCKED, demoLocked } from "@/lib/demo";
import { audit } from "@/lib/server/audit";
import { requireUser } from "@/lib/server/auth";
import { updateCompany } from "@/lib/server/company-store";
import { UserError } from "@/lib/server/users";

export type CompanyState = { error?: string; done?: string; typed?: Record<string, string> } | undefined;

export async function companyAction(_: CompanyState, form: FormData): Promise<CompanyState> {
  const me = await requireUser("company");
  const typed = Object.fromEntries([...form].flatMap(([k, v]) => (typeof v === "string" && !k.startsWith("$") ? [[k, v]] : [])));
  if (demoLocked(me.email)) return { error: DEMO_LOCKED, typed };
  try {
    const changes = await updateCompany(me, typed);
    for (const c of changes) await audit(me, "company", c.field, { from: c.from, to: c.to, ref: "/company" });
    refresh();
    return { done: changes.length > 0 ? "Хадгалагдлаа." : "Өөрчлөлт алга." };
  } catch (e) {
    if (e instanceof UserError) return { error: e.message, typed };
    throw e;
  }
}
