// Everything a role's dashboard shows, read in one go. Each store still checks the company and the role itself.
import { DASHBOARD, type Source } from "../dashboard-layout";
import type { Company } from "../company";
import type { OverviewPerson } from "../overview";
import type { Role } from "../roles";
import type { ShipmentSummary } from "../shipment";
import type { Fact } from "../stats";
import { listAudit, type AuditRow } from "./audit";
import { ALL, recentFacts, type Actor, type Workspace } from "./decisions-store";
import type { QuoteSummary } from "../quote";
import { listQuotes } from "./quotes-store";
import { review, type ReviewItem } from "./review";
import { listShipments } from "./shipments-store";
import { getCompany } from "./company-store";
import { joined, listUsers } from "./users";

export type DashboardData = {
  me: Actor;
  now: number;
  ships: ShipmentSummary[];
  /** Codes being checked, as the review page lists them. */
  queue: ReviewItem[];
  /** The company's last 30 days. */
  facts: Fact[];
  users: OverviewPerson[];
  log: AuditRow[];
  quotes: QuoteSummary[];
  company: Company | null;
};

/** `as`: whose layout is shown; an administrator who also does professional work has two. `ws`: whose work is open; people and the action log are always the whole company's. */
export async function dashboardData(me: Actor, as: Role = me.role, ws: Workspace = ALL): Promise<DashboardData> {
  const need = (s: Source) => DASHBOARD[as].sources.includes(s);
  const [ships, queue, facts, users, log, quotes, company] = await Promise.all([
    need("ships") ? listShipments(me, ws) : [],
    need("queue") ? review(me, ws).then((r) => r.items) : [],
    need("facts") ? recentFacts(me, undefined, ws) : [],
    need("users") ? listUsers(me.companyId) : [],
    need("log") ? listAudit(me.companyId, { limit: 6 }) : [],
    need("quotes") ? listQuotes(me, ws) : [],
    need("company") ? getCompany(me.companyId) : null,
  ]);
  return { me, now: Date.now(), ships, queue, facts, users: users.map((u) => ({ id: u.id, name: u.name, role: u.role, admin: u.admin, active: u.active, joined: joined(u), createdAt: u.createdAt })), log, quotes, company };
}
