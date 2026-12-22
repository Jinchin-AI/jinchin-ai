// The panels of lib/dashboard-layout.ts, drawn from what lib/server/dashboard-data.ts read.
import Link from "next/link";
import type { ReactNode } from "react";
import { describe } from "@/lib/audit";
import { declarantsOf, tasksOf } from "@/lib/coordinate";
import type { PanelId } from "@/lib/dashboard-layout";
import { formatCode } from "@/lib/hs";
import { CHANGE_REASON } from "@/lib/review-reasons";
import { alerts, figures } from "@/lib/overview";
import { can, roleLabel, type Role } from "@/lib/roles";
import type { DashboardData } from "@/lib/server/dashboard-data";
import type { ShipmentSummary } from "@/lib/shipment";
import { agreement, correctionReasons, disagreementPairs, perDay, workload, type Fact } from "@/lib/stats";
import { when } from "@/lib/when";
import { ActiveShipments, Needs } from "./client";
import { Drafts, LocalCosts, SupplierReplies } from "./local-invoices";
import { Card, DayBars, Empty, Item, List, quiet, ShipmentItem, type Tile } from "./parts";
import { ReviewBoard } from "./review-table";
import { TaskBoard } from "./task-board";
import { WorkBoard } from "./ship-table";
import { WriteForm } from "./shipment-forms";

const FEW = 5;
const MONTH = "Сүүлийн 30 хоног.";

const live = (ships: ShipmentSummary[]) => ships.filter((s) => s.status !== "released");
/** Work for a senior: what declarants handed up. The rest waits for a declarant first. */
const escalated = (d: DashboardData) => d.queue.filter((x) => x.holder === "senior");
const nameIn = (d: DashboardData, id: string | null) => d.users.find((u) => u.id === id)?.name ?? "";
const move = (f: Pick<Fact, "suggested_code" | "chosen_code">) => (
  <span className="tabular whitespace-nowrap">
    <span className="text-ink/65">{formatCode(f.suggested_code)}</span> → <strong>{formatCode(f.chosen_code)}</strong>
  </span>
);
const share = (facts: Fact[]) => {
  const a = agreement(facts).share;
  return a == null ? "–" : `${Math.round(a * 100)}%`;
};

function Rows<T>({ list, empty, children }: { list: T[]; empty: string; children: (row: T) => ReactNode }) {
  return list.length === 0 ? <Empty>{empty}</Empty> : <List>{list.slice(0, FEW).map(children)}</List>;
}


const PANEL: Record<PanelId, (p: { d: DashboardData }) => ReactNode> = {
  usage: ({ d }) => (
    <Card title="Ашиглалт" note={`${MONTH} Өдөр бүр хадгалсан бараа.`} wide>
      {d.facts.length === 0 ? <Empty>Энэ хугацаанд хадгалсан бараа алга.</Empty> : <DayBars days={perDay(d.facts, 30, d.now)} unit="бараа" />}
    </Card>
  ),
  workload: ({ d }) => {
    const done = workload(d.facts);
    const open = Map.groupBy(live(d.ships), (s) => s.assignedTo);
    // Those whose work this is, and anyone else a shipment still stands with.
    const staff = d.users.filter((u) => (u.active && can(u, "classify") && u.role !== "client") || open.has(u.id));
    return (
      <Card title="Ажлын ачаалал" note="Нээлттэй ачаа одоогоор. Код сүүлийн 30 хоногт." link={{ href: "/users", label: "Хэрэглэгчид" }}>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-xs text-ink/65">
              <tr>
                <th scope="col" className="py-2 font-medium">Ажилтан</th>
                {["Нээлттэй ачаа", "Хадгалсан код", "Хянасан код"].map((h) => (
                  <th key={h} scope="col" className="py-2 pl-3 text-right font-medium">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-ink/10">
              {staff.map((u) => (
                <tr key={u.id}>
                  <th scope="row" className="py-2 font-normal">
                    <span className="font-semibold">{u.name}</span>
                    <span className="block text-xs text-ink/65">{roleLabel(u)}</span>
                  </th>
                  {[open.get(u.id)?.length ?? 0, done.get(u.id)?.saved ?? 0, done.get(u.id)?.resolved ?? 0].map((n, i) => (
                    <td key={i} className="tabular py-2 pl-3 text-right">{n}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    );
  },
  log: ({ d }) => (
    <Card title="Үйлдлийн бүртгэл" link={{ href: "/audit", label: "Бүгд" }}>
      <Rows list={d.log} empty="Бүртгэл хоосон байна.">
        {(a) => {
          const { title, subject, from, to } = describe(a);
          return <Item key={a.id} title={title} detail={<><span className="block break-words text-ink/80">{subject}{to !== null && `: ${from !== null ? `${from} → ` : ""}${to}`}</span>{nameIn(d, a.user_id)}</>} end={<span className="text-xs text-ink/65">{when(a.created_at, d.now)}</span>} />;
        }}
      </Rows>
    </Card>
  ),
  attention: ({ d }) => {
    const list = d.company ? alerts(d, d.company) : [];
    return (
      <Card title="Анхаарах зүйл" wide>
        {list.length === 0 ? (
          <Empty>Одоогоор анхаарах зүйл алга.</Empty>
        ) : (
          <List>
            {list.map((a) => (
              <Item key={a.id} title={a.text} detail={a.why} end={<Link href={a.href} aria-label={`${a.button}: ${a.text}`} className={quiet}>{a.button}</Link>} />
            ))}
          </List>
        )}
      </Card>
    );
  },
  reviews: ({ d }) => <ReviewBoard items={escalated(d)} now={d.now} early={d.queue.length - escalated(d).length} />,
  disagreements: ({ d }) => (
    <Card title="AI-тай зөрсөн код" note={`${MONTH} ${agreement(d.facts).settled} код шийдэгдсэний ${share(d.facts)}-д нь AI-ийн 6 оронтой код хэвээр үлдсэн.`} link={{ href: "/history", label: "Түүх" }}>
      <Rows list={disagreementPairs(d.facts)} empty="AI-ийн кодыг сольсон тохиолдол алга.">
        {(p) => <Item key={`${p.suggested_code}-${p.chosen_code}`} title={p.example} detail={move(p)} end={`${p.n} удаа`} />}
      </Rows>
    </Card>
  ),
  corrections: ({ d }) => (
    <Card title="Засварын шалтгаан" note={`${MONTH} Илгээсэн кодыг шалгахдаа яагаад зассан.`} link={{ href: "/history", label: "Түүх" }}>
      <Rows list={correctionReasons(d.facts)} empty="Засвар алга.">
        {(r) => <Item key={r.why} title={CHANGE_REASON[r.why]} detail={`Сүүлийнх: ${r.example}`} end={`${r.n} удаа`} />}
      </Rows>
    </Card>
  ),
  work: ({ d }) => (
    <WorkBoard ships={d.ships} me={{ id: d.me.id, role: d.me.role, review: can(d.me.role, "review") }} now={d.now} loose={d.queue.filter((x) => !x.ship && x.holder === "broker").length} />
  ),
  supplier: () => <SupplierReplies />,
  tools: () => (
    <Card title="Хэрэгсэл">
      <List>
        <Item href="/invoice" title="Нэг барааны код олох" detail="Барааны нэрийг бичээд код, татварыг харна" />
        <Item href="/history" title="Код экспортлох" detail="Баталсан кодоо CSV-ээр татна" />
      </List>
    </Card>
  ),
  tasks: ({ d }) => (
    <TaskBoard tasks={tasksOf(d.ships, d.quotes, d.now)} declarants={declarantsOf(d.users, d.ships)} now={d.now} />
  ),
  tracking: ({ d }) => (
    <Card title="Ачааны явц" link={{ href: "/shipments", label: "Бүх ачаа" }}>
      <Rows list={live(d.ships)} empty="Явж буй ачаа алга.">{(s) => <ShipmentItem key={s.id} s={s} now={d.now} people />}</Rows>
    </Card>
  ),
  needs: ({ d }) => <Needs ships={d.ships} />,
  drafts: () => <Drafts />,
  active: ({ d }) => <ActiveShipments ships={d.ships} now={d.now} />,
  costs: () => <LocalCosts />,
  contact: ({ d }) => (
    <Card title="Мэдүүлэгчтэй холбогдох">
      {d.ships.length === 0 ? (
        <Empty>Эхний ачаагаа илгээсний дараа эндээс бичнэ.</Empty>
      ) : (
        <WriteForm ships={d.ships.map(({ id, name }) => ({ id, name }))} label="Асуулт, хүсэлт" button="Мессеж илгээх" />
      )}
    </Card>
  ),
};

export function Panel({ id, d }: { id: PanelId; d: DashboardData }) {
  const Body = PANEL[id];
  return <Body d={d} />;
}

/** The figures on top, for each role its own. */
export function tilesOf(d: DashboardData, as: Role): Tile[] {
  switch (as) {
    case "admin":
      return figures(d);
    case "senior":
    case "broker":
    case "sales":
      // Their tables have their own figures, which are also the filters.
      return [];
    case "client":
      // Figures would be more than a client asks: the panels below say it in words.
      return [];
  }
}
