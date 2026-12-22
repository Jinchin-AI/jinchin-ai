"use client";

import { useActionState, type ReactNode } from "react";
import { nameAction, passwordAction, type AccountState } from "@/app/account/actions";
import { Field } from "./auth-shell";

const INPUT = "w-full rounded-xl border border-ink/20 bg-paper px-4 py-3 text-[15px] placeholder:text-ink/65 focus:border-brand focus:outline-2 focus:outline-brand/25";

function Section({ title, action, button, children }: { title: string; action: (s: AccountState, f: FormData) => Promise<AccountState>; button: string; children: ReactNode }) {
  const [state, run, pending] = useActionState(action, undefined);
  return (
    <section className="rounded-3xl border border-ink/10 bg-paper p-5 sm:p-6">
      <h2 className="mb-4 text-lg font-bold">{title}</h2>
      <form action={run} className="flex flex-col items-start gap-4 [&>label]:w-full [&>label]:max-w-[420px]">
        {children}
        <button
          type="submit"
          disabled={pending}
          className="rounded-full bg-brand px-5 py-2.5 text-sm font-semibold text-on-brand outline-offset-2 hover:bg-brand-strong focus-visible:outline-2 focus-visible:outline-brand disabled:opacity-60"
        >
          {button}
        </button>
        <p role="status" className={`text-sm empty:hidden ${state?.error ? "text-warn" : "text-brand"}`}>
          {state?.error ?? state?.done}
        </p>
      </form>
    </section>
  );
}

export function AccountForms({ name, email }: { name: string; email: string }) {
  return (
    <>
      <Section title="Хувийн мэдээлэл" action={nameAction} button="Хадгалах">
        <Field label="Нэр">
          <input name="name" required maxLength={200} autoComplete="name" defaultValue={name} className={INPUT} />
        </Field>
        <p className="text-sm text-ink/65">Нэвтрэх имэйл: {email}</p>
      </Section>
      <Section title="Нууц үг" action={passwordAction} button="Нууц үг солих">
        <Field label="Одоогийн нууц үг">
          <input name="current" type="password" required autoComplete="current-password" className={INPUT} />
        </Field>
        <Field label="Шинэ нууц үг" hint="Дор хаяж 8 тэмдэгт">
          <input name="next" type="password" required minLength={8} autoComplete="new-password" className={INPUT} />
        </Field>
        <Field label="Шинэ нууц үг дахин">
          <input name="again" type="password" required minLength={8} autoComplete="new-password" className={INPUT} />
        </Field>
      </Section>
    </>
  );
}
