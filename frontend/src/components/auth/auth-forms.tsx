"use client";

import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useActionState, useState } from "react";
import { login, signup } from "@/app/login/actions";
import { AuthShell, ErrorLine, Field, INPUT, LINK, PasswordInput, SECOND, Submit, safely } from "./auth-shell";

/** The page that a link asked for. Empty otherwise: then the server sends each role to its own start page. */
function Next() {
  return <input type="hidden" name="next" value={useSearchParams().get("next") ?? ""} />;
}

/** `demo`: the one-click demo is on. */
export function LoginForm({ demo }: { demo: boolean }) {
  const [state, action, pending] = useActionState(safely(login), undefined);
  const [forgot, setForgot] = useState(false);
  const wrong = !!state?.error && !pending;
  return (
    <AuthShell
      title="Тавтай морил."
      lead="Бүртгэлтэй имэйл хаягаараа нэвтэрнэ үү."
      foot={
        <>
          Бүртгэлгүй юу?{" "}
          <Link href="/signup" className={LINK}>
            Компани бүртгүүлэх
          </Link>
        </>
      }
    >
      <div className="flex flex-col gap-6">
        <form action={action} className="flex flex-col gap-5">
          <Suspense>
            <Next />
          </Suspense>
          <Field label="Имэйл хаяг">
            <input name="email" type="email" autoComplete="username" required placeholder="name@company.mn" defaultValue={state?.email} aria-invalid={wrong || undefined} className={INPUT} />
          </Field>
          <PasswordInput
            label="Нууц үг"
            invalid={wrong}
            aside={
              <button type="button" aria-expanded={forgot} aria-controls="forgot" onClick={() => setForgot(!forgot)} className={`${LINK} cursor-pointer`}>
                Нууц үгээ мартсан уу?
              </button>
            }
          />
          {/* No mail is sent from here: an admin makes the link (Хэрэглэгчид), and it leads to /invite. */}
          <div id="forgot" hidden={!forgot} className="rounded-xl border border-line bg-paper px-4 py-3.5 text-sm leading-relaxed text-muted">
            Компанийнхаа админаас шинэ холбоос аваарай. Холбоосоор ороод шинэ нууц үгээ тохируулна. Админ нь та бол{" "}
            <Link href="/contact" className={LINK}>
              бидэнтэй холбогдоно уу
            </Link>
            .
          </div>
          <ErrorLine state={pending ? undefined : state} />
          <Submit pending={pending} busy="Нэвтэрч байна…">
            Нэвтрэх
            <ArrowRight className="size-[18px]" aria-hidden />
          </Submit>
        </form>
        {demo && (
          <>
            <p className="flex items-center gap-4 text-sm text-muted before:h-px before:flex-1 before:bg-line after:h-px after:flex-1 after:bg-line">эсвэл</p>
            <Link href="/demo" className={SECOND}>
              Туршиж үзэх
            </Link>
          </>
        )}
      </div>
    </AuthShell>
  );
}

export function SignupForm() {
  const [state, action, pending] = useActionState(safely(signup), undefined);
  return (
    <AuthShell
      title="Компани бүртгүүлэх"
      lead="Та админ болж, дараа нь хамт олноо нэмж, эрх олгоно."
      foot={
        <>
          Бүртгэлтэй юу?{" "}
          <Link href="/login" className={LINK}>
            Нэвтрэх
          </Link>
        </>
      }
    >
      <form action={action} className="flex flex-col gap-5">
        <Field label="Компанийн нэр">
          <input name="company" required autoComplete="organization" defaultValue={state?.company} className={INPUT} />
        </Field>
        <Field label="Таны нэр">
          <input name="name" required autoComplete="name" defaultValue={state?.name} className={INPUT} />
        </Field>
        <Field label="Имэйл хаяг">
          <input name="email" type="email" required autoComplete="username" placeholder="name@company.mn" defaultValue={state?.email} className={INPUT} />
        </Field>
        <PasswordInput label="Нууц үг" fresh />
        <ErrorLine state={state} />
        <Submit pending={pending} busy="Бүртгэж байна…">
          Бүртгүүлэх
        </Submit>
      </form>
    </AuthShell>
  );
}
