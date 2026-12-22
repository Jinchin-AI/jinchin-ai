"use client";

import { ChevronRight, FileCheck2, LoaderCircle, Settings2, ShieldCheck, Truck, UserRound } from "lucide-react";
import Link from "next/link";
import { useActionState } from "react";
import { demoLogin } from "@/app/login/actions";
import { DEMO_TASK } from "@/lib/demo";
import { COPY } from "@/lib/landing-copy";
import type { Role } from "@/lib/roles";
import { AuthShell, ErrorLine, LINK, safely } from "./auth-shell";

const ICON = { client: UserRound, broker: FileCheck2, senior: ShieldCheck, sales: Truck, admin: Settings2 };

/** The demo company in one click, as one of its people. Real accounts never choose a role: it comes with the account. */
export function DemoRoles({ roles }: { roles: readonly Role[] }) {
  const enter = safely(demoLogin);
  const [state, action, pending] = useActionState(enter, undefined);
  return (
    <AuthShell
      title="Туршилтын орчин"
      lead="Туршиж үзэх хэрэглэгчийн дүрээ сонгоно уу. Нууц үг хэрэггүй."
      foot={
        <>
          Бүртгэлтэй юу?{" "}
          <Link href="/login" className={LINK}>
            Нэвтрэх
          </Link>
        </>
      }
    >
      <form action={action} className="flex flex-col gap-2.5">
        {roles.map((role) => (
          <RoleButton key={role} role={role} pending={pending} />
        ))}
        <ErrorLine state={state} />
        <p className="pt-1.5 text-[13px] text-muted">Зөвхөн туршилтын өгөгдөл ашиглана.</p>
      </form>
    </AuthShell>
  );
}

function RoleButton({ role, pending }: { role: Role; pending: boolean }) {
  const Icon = ICON[role];
  return (
    <button type="submit" name="role" value={role} disabled={pending} className="group flex min-h-[68px] w-full cursor-pointer items-center gap-3.5 rounded-xl border border-line bg-paper px-4 py-3 text-left outline-offset-2 transition-colors hover:border-brand focus-visible:outline-2 focus-visible:outline-brand disabled:cursor-wait disabled:opacity-60">
      <Icon className="size-[22px] shrink-0 text-brand-strong" strokeWidth={1.75} aria-hidden />
      <span className="min-w-0 flex-1">
        <span className="block text-[16px] font-semibold">{COPY.mn.product.roles[role][0]}</span>
        <span className="block text-[14px] leading-snug text-muted">{DEMO_TASK[role]}</span>
      </span>
      {pending ? <LoaderCircle className="size-[18px] shrink-0 text-muted motion-safe:animate-spin" aria-hidden /> : <ChevronRight className="size-[18px] shrink-0 text-muted transition-transform group-hover:translate-x-0.5" aria-hidden />}
    </button>
  );
}
