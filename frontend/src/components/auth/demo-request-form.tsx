"use client";

import Link from "next/link";
import { useActionState } from "react";
import { requestDemo } from "@/app/contact/actions";
import { COPY, VOLUMES, type Copy } from "@/lib/landing-copy";
import { AuthShell, BUTTON, ErrorLine, Field, INPUT, LINK, Submit, safely } from "./auth-shell";

type Words = Copy["demo"];

function Form({ t, state, action, pending }: { t: Words; state: Awaited<ReturnType<typeof requestDemo>>; action: (f: FormData) => void; pending: boolean }) {
  const v = state?.values;
  return (
    <form action={action} className="flex flex-col gap-4">
      <Field label={t.company}>
        <input name="company" required maxLength={100} autoComplete="organization" defaultValue={v?.company} className={INPUT} />
      </Field>
      <Field label={t.name}>
        <input name="name" required maxLength={100} autoComplete="name" defaultValue={v?.name} className={INPUT} />
      </Field>
      <Field label={t.email}>
        <input name="email" type="email" required maxLength={200} autoComplete="email" defaultValue={v?.email} className={INPUT} />
      </Field>
      <Field label={t.phone}>
        <input name="phone" type="tel" maxLength={40} autoComplete="tel" defaultValue={v?.phone} className={INPUT} />
      </Field>
      <Field label={t.volume}>
        {/* The key: a select does not take a new defaultValue after the form is reset. */}
        <select key={v?.volume} name="volume" defaultValue={v?.volume ?? ""} className={INPUT}>
          <option value="">{t.pick}</option>
          {VOLUMES.map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
      </Field>
      <Field label={t.message}>
        <textarea name="message" rows={3} maxLength={1000} defaultValue={v?.message} className={`${INPUT} h-auto py-3`} />
      </Field>
      <input name="website" tabIndex={-1} autoComplete="off" aria-hidden className="hidden" />
      <ErrorLine state={state?.error ? { error: t.failed || state.error } : undefined} />
      <Submit pending={pending} busy={t.sending}>
        {t.send}
      </Submit>
    </form>
  );
}

/** The form on its own page. `tryNow`: the one-click demo login is on, so there is something to open while waiting for an answer. */
export function DemoRequestForm({ tryNow }: { tryNow: boolean }) {
  const [state, action, pending] = useActionState(safely(requestDemo), undefined);
  const t = COPY.mn.demo;
  const foot = (
    <>
      Бүртгэлтэй юу?{" "}
      <Link href="/login" className={LINK}>
        Нэвтрэх
      </Link>
    </>
  );

  if (state?.sent)
    return (
      <AuthShell title={t.sent} lead={t.sentText} foot={foot}>
        <div role="status" className="flex flex-col gap-3">
          <p className="text-[15px]">{tryNow ? "Хүлээх зуураа туршилтын компанийг нээж үзээрэй. Нууц үг хэрэггүй." : "Баярлалаа."}</p>
          <Link href={tryNow ? "/login" : "/"} className={BUTTON}>
            {tryNow ? "Туршиж үзэх" : "Нүүр хуудас"}
          </Link>
        </div>
      </AuthShell>
    );

  return (
    <AuthShell title={t.title} lead={t.lead} foot={foot}>
      <Form t={t} state={state} action={action} pending={pending} />
    </AuthShell>
  );
}
