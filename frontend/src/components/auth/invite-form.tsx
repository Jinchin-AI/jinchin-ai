"use client";

import { useActionState } from "react";
import { acceptInvite } from "@/app/invite/actions";
import { ErrorLine, Field, INPUT, PasswordInput, Submit, safely } from "./auth-shell";

export function InviteForm({ token, email }: { token: string; email: string }) {
  const [state, action, pending] = useActionState(safely(acceptInvite), undefined);
  return (
    <form action={action} className="flex flex-col gap-5">
      <input type="hidden" name="t" value={token} />
      <Field label="Имэйл хаяг">
        <input type="email" autoComplete="username" readOnly value={email} className={INPUT} />
      </Field>
      <PasswordInput label="Шинэ нууц үг" fresh />
      <ErrorLine state={state} />
      <Submit pending={pending} busy="Нэвтэрч байна…">
        Нууц үг тохируулж нэвтрэх
      </Submit>
    </form>
  );
}
