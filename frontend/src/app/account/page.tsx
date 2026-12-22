import type { Metadata } from "next";
import { Suspense } from "react";
import { AccountForms } from "@/components/auth/account-forms";
import { Loading, PageHead } from "@/components/dashboard/parts";
import { ROLE_INFO, roleLabel } from "@/lib/roles";
import { requireUser } from "@/lib/server/auth";

export const metadata: Metadata = { title: "Тохиргоо" };

async function Account() {
  const me = await requireUser();
  return (
    <div className="flex w-full max-w-[720px] flex-col gap-5">
      <PageHead title="Тохиргоо" lead={`${roleLabel(me)}, ${me.companyName}. ${ROLE_INFO[me.role].about}`} />
      <AccountForms name={me.name} email={me.email} />
    </div>
  );
}

export default function Page() {
  return (
    <Suspense fallback={<Loading />}>
      <Account />
    </Suspense>
  );
}
