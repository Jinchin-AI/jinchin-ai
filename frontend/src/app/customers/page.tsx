import type { Metadata } from "next";
import { Suspense } from "react";
import { CustomerBoard } from "@/components/dashboard/customer-forms";
import { Loading, PageHead } from "@/components/dashboard/parts";
import { quoteTodos, shipTodos } from "@/lib/coordinate";
import { dueState } from "@/lib/due";
import { requireUser } from "@/lib/server/auth";
import { listCustomers } from "@/lib/server/customers-store";
import { listQuotes } from "@/lib/server/quotes-store";
import { listShipments } from "@/lib/server/shipments-store";
import { listClients } from "@/lib/server/users";

export const metadata: Metadata = { title: "Харилцагчид" };

async function Customers({ searchParams }: Pick<PageProps<"/customers">, "searchParams">) {
  const me = await requireUser("customers");
  const adding = (await searchParams).new === "1";
  const [customers, firms, ships, quotes] = await Promise.all([listCustomers(me), listClients(me.companyId), listShipments(me), listQuotes(me)]);
  const now = new Date().getTime();
  const rows = customers.map((c) => {
    const own = ships.filter((s) => s.clientId === c.id);
    const asked = quotes.filter((q) => q.clientId === c.id);
    return {
      ...c,
      open: own.filter((s) => s.status !== "released").length,
      late: own.filter((s) => dueState(s, now) === "late").length,
      todo: own.filter((s) => shipTodos(s, now).length > 0).length + asked.filter((q) => quoteTodos(q, now).length > 0).length,
      quotes: asked.length,
      last: own.map((s) => s.createdAt).sort((a, b) => Date.parse(b) - Date.parse(a))[0] ?? null,
    };
  });
  return (
    <div className="flex w-full max-w-[1160px] flex-col gap-4">
      <PageHead title="Харилцагчид" lead="Бүртгэл, холбоо барих мэдээлэл, нээлттэй ажил." />
      <CustomerBoard key={String(adding)} rows={rows} firms={firms} now={now} adding={adding} />
    </div>
  );
}

export default function Page({ searchParams }: PageProps<"/customers">) {
  return (
    <Suspense fallback={<Loading />}>
      <Customers searchParams={searchParams} />
    </Suspense>
  );
}
