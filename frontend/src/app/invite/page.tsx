import type { Metadata } from "next";
import { io } from "next/cache";
import Link from "next/link";
import { Suspense } from "react";
import { AuthShell, LINK } from "@/components/auth/auth-shell";
import { InviteForm } from "@/components/auth/invite-form";
import { roleLabel } from "@/lib/roles";
import { invited } from "@/lib/server/invite";

// The address holds the token, so it is not passed on to other sites.
export const metadata: Metadata = { title: "Урилга", referrer: "no-referrer", robots: { index: false } };

async function Invite({ searchParams }: Pick<PageProps<"/invite">, "searchParams">) {
  const { t } = await searchParams;
  const token = typeof t === "string" ? t : "";
  // Whether the link has expired depends on the clock.
  await io();
  const u = await invited(token);
  return (
    <AuthShell
      title={u ? `Сайн байна уу, ${u.name}` : "Холбоос хүчингүй байна"}
      lead={u ? `${u.companyName} таныг «${roleLabel(u)}» эрхээр урьсан байна.` : "Хугацаа нь дууссан эсвэл аль хэдийн ашиглагдсан байна."}
      foot={
        <Link href="/login" className={LINK}>
          Нэвтрэх хуудас
        </Link>
      }
    >
      {u ? <InviteForm token={token} email={u.email} /> : <p className="text-[15px]">Урьсан компаниасаа шинэ холбоос аваарай.</p>}
    </AuthShell>
  );
}

export default function Page({ searchParams }: PageProps<"/invite">) {
  return (
    <Suspense>
      <Invite searchParams={searchParams} />
    </Suspense>
  );
}
