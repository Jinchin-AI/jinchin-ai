// One dashboard: the layout of a role, filled with what this person may read.
import Link from "next/link";
import { DASHBOARD, panelsFor } from "@/lib/dashboard-layout";
import type { Role } from "@/lib/roles";
import { openWorkspace, type SessionUser } from "@/lib/server/auth";
import { dashboardData } from "@/lib/server/dashboard-data";
import { Panel, tilesOf } from "./panels";
import { PageHead, primary, quiet, Tiles } from "./parts";

export async function DashboardView({ me, as = me.role }: { me: SessionUser; as?: Role }) {
  const { title, actions } = DASHBOARD[as];
  const { ws, name } = await openWorkspace(me);
  const d = await dashboardData(me, as, ws);
  const tiles = tilesOf(d, as);
  return (
    <div className="flex w-full max-w-[1040px] flex-col gap-5">
      <PageHead title={title} of={name} lead={`${me.name}, ${me.companyName}`}>
        {actions.map((a, i) => (
          <Link key={a.href} href={a.href} className={i === 0 ? primary : quiet}>
            {a.label}
          </Link>
        ))}
      </PageHead>
      {tiles.length > 0 && <Tiles list={tiles} />}
      <div className="grid items-start gap-4 lg:grid-cols-2">
        {panelsFor(as).map((id) => (
          <Panel key={id} id={id} d={d} />
        ))}
      </div>
    </div>
  );
}
