"use server";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { endSession, startSession } from "@/lib/server/auth";
import { checkLogin, createCompany, normalEmail, UserError } from "@/lib/server/users";
import { HOME } from "@/lib/roles";

export type FormState = { error?: string; email?: string } | undefined;

const field = (f: FormData, k: string) => String(f.get(k) ?? "");

// Wrong-password limit per email and per address: 5 tries, then a 5-minute wait. In memory, so a restart clears it.
const LIMIT = 5;
const WINDOW = 5 * 60_000;
const fails = new Map<string, { n: number; until: number }>();

function blocked(keys: string[], now: number): boolean {
  return keys.some((k) => {
    const f = fails.get(k);
    return !!f && f.n >= LIMIT && f.until > now;
  });
}
function failed(keys: string[], now: number) {
  for (const k of keys) {
    const f = fails.get(k);
    const fresh = !f || f.until <= now;
    fails.set(k, { n: fresh ? 1 : f.n + 1, until: now + WINDOW });
  }
}

/** Only paths inside this site, so a link cannot send the user elsewhere after login. */
function safeNext(v: string): string {
  return v.startsWith("/") && !v.startsWith("//") && !v.startsWith("/\\") ? v : "/";
}

export async function login(_: FormState, form: FormData): Promise<FormState> {
  const email = normalEmail(field(form, "email"));
  const password = field(form, "password");
  if (!email || !password) return { error: "И-мэйл, нууц үгээ бичнэ үү.", email };

  const h = await headers();
  const ip = h.get("x-real-ip") ?? h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
  const keys = [`e:${email}`, `ip:${ip}`];
  const now = Date.now();
  if (blocked(keys, now)) return { error: "Олон удаа буруу оруулсан тул 5 минут хүлээгээд дахин оролдоно уу.", email };

  const user = await checkLogin(email, password);
  if (!user) {
    failed(keys, now);
    return { error: "И-мэйл эсвэл нууц үг буруу байна.", email };
  }
  keys.forEach((k) => fails.delete(k));
  await startSession(user);
  // A deep link wins; otherwise the role's own start page.
  const next = field(form, "next");
  redirect(next ? safeNext(next) : HOME[user.role]);
}

export async function signup(_: FormState, form: FormData): Promise<FormState> {
  const email = field(form, "email");
  try {
    const user = await createCompany({
      company: field(form, "company"),
      name: field(form, "name"),
      email,
      password: field(form, "password"),
    });
    await startSession(user);
  } catch (e) {
    if (e instanceof UserError) return { error: e.message, email };
    throw e;
  }
  redirect("/users");
}

export async function logout(): Promise<void> {
  await endSession();
  redirect("/login");
}
