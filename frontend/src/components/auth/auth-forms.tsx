"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useActionState, type ReactNode } from "react";
import { login, signup, type FormState } from "@/app/login/actions";

const INPUT =
  "w-full rounded-xl border border-ink/20 bg-paper px-4 py-3 text-[15px] placeholder:text-ink/40 focus:border-brand focus:outline-2 focus:outline-brand/25";
const BUTTON =
  "mt-2 w-full rounded-full bg-brand px-5 py-3 text-sm font-semibold text-on-brand outline-offset-2 hover:bg-brand-strong focus-visible:outline-2 focus-visible:outline-brand disabled:cursor-wait disabled:opacity-60";

function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="flex flex-col gap-1.5 text-sm font-medium">
      {label}
      {children}
      {hint && <span className="text-xs font-normal text-ink/55">{hint}</span>}
    </label>
  );
}

function Shell({ title, lead, children, foot }: { title: string; lead: string; children: ReactNode; foot: ReactNode }) {
  return (
    <div className="flex w-full max-w-[400px] flex-col gap-6 pt-6 sm:pt-12">
      <div className="flex flex-col items-center gap-3 text-center">
        <span className="flex size-11 items-center justify-center rounded-full bg-brand text-lg font-bold text-on-brand" aria-hidden>
          Ж
        </span>
        <h1 className="text-[26px] font-bold leading-tight">{title}</h1>
        <p className="text-[15px] text-ink/65">{lead}</p>
      </div>
      <div className="rounded-3xl border border-ink/10 bg-paper p-6 shadow-[0_1px_0_rgb(0_0_0/0.03)] sm:p-7">{children}</div>
      <p className="text-center text-sm text-ink/65">{foot}</p>
    </div>
  );
}

function ErrorLine({ state }: { state: FormState }) {
  return (
    <p role="alert" aria-live="polite" className={state?.error ? "rounded-xl bg-warn/10 px-3.5 py-2.5 text-sm text-warn" : "sr-only"}>
      {state?.error ?? ""}
    </p>
  );
}

export function LoginForm() {
  // Empty unless a link asked for a page: then the server sends each role to its own start page.
  const next = useSearchParams().get("next") ?? "";
  const [state, action, pending] = useActionState(login, undefined);
  return (
    <Shell
      title="Жинчин AI-д нэвтрэх"
      lead="Компанийнхаа бүртгэлээр нэвтэрнэ үү."
      foot={
        <>
          Компани тань бүртгэлгүй юу?{" "}
          <Link href="/signup" className="font-semibold text-brand hover:underline">
            Компани бүртгүүлэх
          </Link>
        </>
      }
    >
      <form action={action} className="flex flex-col gap-4">
        <input type="hidden" name="next" value={next} />
        <Field label="И-мэйл">
          <input name="email" type="email" autoComplete="username" required defaultValue={state?.email} className={INPUT} />
        </Field>
        <Field label="Нууц үг">
          <input name="password" type="password" autoComplete="current-password" required className={INPUT} />
        </Field>
        <ErrorLine state={state} />
        <button type="submit" disabled={pending} className={BUTTON}>
          {pending ? "Нэвтэрч байна…" : "Нэвтрэх"}
        </button>
      </form>
    </Shell>
  );
}

export function SignupForm() {
  const [state, action, pending] = useActionState(signup, undefined);
  return (
    <Shell
      title="Компани бүртгүүлэх"
      lead="Та админ болж, дараа нь хамт олноо нэмж, эрх олгоно."
      foot={
        <>
          Бүртгэлтэй юу?{" "}
          <Link href="/login" className="font-semibold text-brand hover:underline">
            Нэвтрэх
          </Link>
        </>
      }
    >
      <form action={action} className="flex flex-col gap-4">
        <Field label="Компанийн нэр">
          <input name="company" required autoComplete="organization" className={INPUT} />
        </Field>
        <Field label="Таны нэр">
          <input name="name" required autoComplete="name" className={INPUT} />
        </Field>
        <Field label="И-мэйл">
          <input name="email" type="email" required autoComplete="username" defaultValue={state?.email} className={INPUT} />
        </Field>
        <Field label="Нууц үг" hint="Дор хаяж 8 тэмдэгт">
          <input name="password" type="password" required minLength={8} autoComplete="new-password" className={INPUT} />
        </Field>
        <ErrorLine state={state} />
        <button type="submit" disabled={pending} className={BUTTON}>
          {pending ? "Бүртгэж байна…" : "Бүртгүүлэх"}
        </button>
      </form>
    </Shell>
  );
}
