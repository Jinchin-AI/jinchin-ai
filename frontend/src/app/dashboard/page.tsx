import type { Metadata } from "next";
import { Suspense } from "react";
import { Loading } from "@/components/dashboard/parts";
import { DashboardView } from "@/components/dashboard/view";
import { requireUser } from "@/lib/server/auth";

export const metadata: Metadata = { title: "Самбар" };

async function Dashboard() {
  return <DashboardView me={await requireUser()} />;
}

export default function Page() {
  return (
    <Suspense fallback={<Loading />}>
      <Dashboard />
    </Suspense>
  );
}
