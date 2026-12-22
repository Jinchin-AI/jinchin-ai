import type { Metadata } from "next";
import { Suspense } from "react";
import { DashboardView } from "@/components/dashboard/view";
import { Loading } from "@/components/dashboard/parts";
import { requireUser } from "@/lib/server/auth";

export const metadata: Metadata = { title: "Компанийн самбар" };

/** The administrator's dashboard for someone who also does professional work and has a dashboard of their own. */
async function Overview() {
  return <DashboardView me={await requireUser("company")} as="admin" />;
}

export default function Page() {
  return (
    <Suspense fallback={<Loading />}>
      <Overview />
    </Suspense>
  );
}
