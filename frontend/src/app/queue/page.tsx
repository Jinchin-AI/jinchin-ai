import type { Metadata } from "next";
import { Suspense } from "react";
import { Loading } from "@/components/dashboard/parts";
import { Queue } from "@/components/queue";

export const metadata: Metadata = { title: "Хянах бараа" };

async function Workspace({ searchParams }: PageProps<"/queue">) {
  const p = await searchParams;
  const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);
  const start = { ship: one(p.ship), tab: one(p.tab), id: one(p.id) };
  // Another link is another start, also when the page was open before.
  return <Queue key={JSON.stringify(start)} start={start} />;
}

export default function Page(props: PageProps<"/queue">) {
  return (
    <Suspense fallback={<Loading />}>
      <Workspace {...props} />
    </Suspense>
  );
}
