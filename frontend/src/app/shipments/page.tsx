import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ShipBoard } from "@/components/dashboard/ship-table";
import { byUrgency, Cards } from "@/components/dashboard/client";
import { Card, Empty, Loading, PageHead, primary } from "@/components/dashboard/parts";
import { openWorkspace, requireUser } from "@/lib/server/auth";
import { listShipments } from "@/lib/server/shipments-store";
import { declarantsOf } from "@/lib/coordinate";
import { listUsers } from "@/lib/server/users";
import { can } from "@/lib/roles";
import { isShipmentStatus, SHIPMENT_LABEL, SHIPMENT_STATUSES } from "@/lib/shipment";

export const metadata: Metadata = { title: "Ачаа" };

async function Shipments({ searchParams }: Pick<PageProps<"/shipments">, "searchParams">) {
  const me = await requireUser();
  const { ws, name } = await openWorkspace(me);
  const assign = can(me.role, "assign");
  // How busy each declarant is counts every client's shipments, not only those of the open workspace.
  const [all, people, every] = await Promise.all([listShipments(me, ws), assign ? listUsers(me.companyId) : null, assign && ws.kind !== "all" ? listShipments(me) : null]);
  if (me.role !== "client") {
    return (
      <div className="flex w-full max-w-[1240px] flex-col gap-4">
        <PageHead title="Ачаа" of={name} lead="Компанийн бүх ачаа, дараагийн алхам, хариуцсан мэдүүлэгч.">
          {can(me, "classify") && invoice}
        </PageHead>
        <ShipBoard ships={all} me={{ id: me.id, role: me.role, review: can(me.role, "review") }} now={new Date().getTime()} declarants={people ? declarantsOf(people, every ?? all) : undefined} />
      </div>
    );
  }
  const { status } = await searchParams;
  const only = isShipmentStatus(status) ? status : null;
  const shown = only ? all.filter((s) => s.status === only) : all;
  const filters = [{ key: null, label: "Бүгд", n: all.length }, ...SHIPMENT_STATUSES.map((key) => ({ key, label: key === "new" ? "Илгээсэн" : SHIPMENT_LABEL[key], n: all.filter((s) => s.status === key).length }))];
  return (
    <div className="flex w-full max-w-[1040px] flex-col gap-5">
      <PageHead title="Миний ачаа" lead={me.clientName ? "Танай компанийн илгээсэн нэхэмжлэх бүрийн явц." : "Илгээсэн нэхэмжлэх бүрийн явц."}>
        {invoice}
      </PageHead>
      <nav aria-label="Төлөвөөр шүүх" className="flex flex-wrap gap-1.5">
        {filters.map((f) => (
          <Link
            key={f.label}
            href={f.key ? `/shipments?status=${f.key}` : "/shipments"}
            aria-current={f.key === only ? "true" : undefined}
            className={`rounded-full px-3.5 py-1.5 text-sm focus-visible:outline-2 focus-visible:outline-brand ${f.key === only ? "bg-brand/10 font-semibold text-brand-strong" : "text-ink/70 hover:bg-ink/5"}`}
          >
            {f.label} {f.n}
          </Link>
        ))}
      </nav>
      {shown.length > 0 ? (
        <Cards ships={byUrgency(shown)} />
      ) : (
        <Card title={only ? SHIPMENT_LABEL[only] : "Бүх ачаа"}>
          <Empty>{all.length === 0 ? "Нэхэмжлэхээ мэдүүлэгчид илгээхэд ачаа энд бүртгэгдэнэ." : "Ийм төлөвтэй ачаа алга."}</Empty>
        </Card>
      )}
    </div>
  );
}

const invoice = (
  <Link href="/invoice" className={primary}>
    Нэхэмжлэх оруулах
  </Link>
);

export default function Page({ searchParams }: PageProps<"/shipments">) {
  return (
    <Suspense fallback={<Loading />}>
      <Shipments searchParams={searchParams} />
    </Suspense>
  );
}
