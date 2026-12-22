import type { Metadata } from "next";
import { Suspense } from "react";
import { ClientHistory } from "@/components/client-history";
import { Loading, PageHead } from "@/components/dashboard/parts";
import { History } from "@/components/history";
import { openWorkspace, requireUser } from "@/lib/server/auth";
import { HISTORY_ROWS, historyRows } from "@/lib/server/review";
import { clientProducts } from "@/lib/server/shipments-store";
import { when } from "@/lib/when";

export const metadata: Metadata = { title: "Түүх" };

async function Page_() {
  const me = await requireUser("history");
  if (me.role !== "client") {
    const { ws, name } = await openWorkspace(me);
    const rows = await historyRows(me, ws);
    return (
      <div className="flex w-full max-w-[1040px] flex-col gap-5">
        <PageHead title="Түүх" of={name} lead="Хадгалсан бараа бүрийн код, одоо хэнд байгаа, хэн баталсан." />
        <History rows={rows} dates={Object.fromEntries(rows.map((r) => [r.id, when(r.at)]))} full={rows.length === HISTORY_ROWS} />
      </div>
    );
  }
  const list = await clientProducts(me);
  return (
    <div className="flex w-full max-w-[1040px] flex-col gap-5">
      <PageHead title="Миний бараа" lead="Танай илгээсэн бараа бүрийн код. Мэдүүлэгч шалгасан код эцсийнх болно." />
      <ClientHistory list={list} dates={Object.fromEntries(list.map((p) => [p.key, when(p.at)]))} />
    </div>
  );
}

export default function Page() {
  return (
    <Suspense fallback={<Loading />}>
      <Page_ />
    </Suspense>
  );
}
