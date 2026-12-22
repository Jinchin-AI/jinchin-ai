// Checking codes: whose turn each one is, what was said about it, and settling it. A declarant works on their own
// shipments and on those nobody has (shipments-store.ts); a senior on whatever declarants hand up.
import type { Decision } from "../decisions";
import { can, holderOf, type EventKind } from "../roles";
import type { ChangeReason, EscalateReason, MissingFact } from "../review-reasons";
import { ALL, DecisionError, escalateRow, listEvents, listRows, resolveRow, returnRow, seeEvents, type Actor, type DecisionEvent, type Words, type Workspace } from "./decisions-store";
import { askAbout, closeQuestions, threads, workplace, type Thread } from "./shipments-store";
import { natFor } from "./nat-codes";
import { riskOf, type Risk } from "./risk";
import { listUsers } from "./users";

export type Handover = { id: string; kind: EventKind; by: string; at: string; text: string; reason: EscalateReason | null; missing: MissingFact[] };
export type ReviewItem = {
  decision: Decision;
  holder: "broker" | "senior";
  /** The shipment it belongs to and what its client was asked; null for a product sent alone. */
  ship: Thread | null;
  /** Between declarant and senior, oldest first. */
  talk: Handover[];
  risk: Risk;
  /** Since when it waits for whoever has it now. */
  since: string;
};
export type Review = {
  items: ReviewItem[];
  /** Settled by a senior for this declarant, not read yet. */
  answered: ReviewItem[];
};

const forbidden = () => new DecisionError("Энэ үйлдлийг хийх эрхгүй байна.", 403);

const talkOf = (events: DecisionEvent[], names: Map<string, string>): Handover[] =>
  events.toReversed().map((e) => ({ id: e.id, kind: e.kind, by: names.get(e.user_id) ?? "", at: e.created_at, text: e.text, reason: e.reason, missing: e.missing }));

/** Who handed it to a senior. */
const askerOf = (d: Decision, events: DecisionEvent[]) => events.find((e) => e.kind === "escalate")?.user_id ?? (d.submitted_role === "broker" ? d.user_id : null);

/** `ws`: only the codes of one workspace. */
export async function review(actor: Actor, ws: Workspace = ALL): Promise<Review> {
  if (!can(actor, "queue")) throw forbidden();
  // Read as a senior reads: a declarant's own list leaves out what they handed up.
  const [rows, events, ships, people] = await Promise.all([listRows({ ...actor, role: "senior" }, undefined, 1000, ws), listEvents(actor.companyId), threads(actor), listUsers(actor.companyId)]);
  // Old codes still open can lie beyond the newest thousand rows.
  const open = new Map((await listRows({ ...actor, role: "senior" }, "review", 1000, ws)).map((d) => [d.id, d]));
  const names = new Map(people.map((u) => [u.id, u.name]));
  /** Can still finish what they started; the codes of someone who left are any declarant's. */
  const works = new Set(people.filter((u) => u.active && can(u, "review")).map((u) => u.id));
  const of = Map.groupBy(events, (e) => e.decision_id);
  const broker = actor.role === "broker";
  const item = (d: Decision): ReviewItem => {
    const own = of.get(d.id) ?? [];
    return { decision: { ...d, nat_code: natFor(d.chosen_code, d.nat_code) }, holder: holderOf(d.submitted_role ?? "broker", own[0]?.kind), ship: ships[d.id] ?? null, talk: talkOf(own, names), risk: riskOf(d, own.find((e) => e.kind === "escalate")?.missing), since: own[0]?.created_at ?? d.created_at };
  };
  const items = [...open.values()].map(item).filter((x) => {
    if (!broker) return true;
    const asker = askerOf(x.decision, of.get(x.decision.id) ?? []);
    const mine = asker === actor.id;
    if (x.holder === "senior") return mine;
    return x.ship ? !x.ship.assignedTo || x.ship.assignedTo === actor.id : x.talk.length === 0 || mine || !asker || !works.has(asker);
  });
  const answered = !broker ? [] : rows.filter((d) => {
    const own = of.get(d.id) ?? [];
    return own[0]?.kind === "resolve" && !own[0].seen_at && askerOf(d, own) === actor.id;
  }).map(item);
  return { items, answered };
}

/** Settles a code and ends what was being asked about it. */
export async function settle(actor: Actor, id: string, code: string, note: string | null, nat: string | null, why: unknown = null): Promise<Decision> {
  const place = await workplace(actor, id);
  const done = await resolveRow(actor, id, code, note, nat, why);
  // The code is settled either way; the rest only tidies up after it.
  await place?.begin().catch((e) => console.error("taking the shipment failed", e));
  await closeQuestions(actor, id).catch((e) => console.error("closing questions failed", e));
  return done;
}

export async function escalate(actor: Actor, id: string, w: Words): Promise<string> {
  const place = await workplace(actor, id);
  const product = await escalateRow(actor, id, w);
  await place?.begin();
  return product;
}

export const sendBack = (actor: Actor, id: string, w: Words) => returnRow(actor, id, w);

/** The declarant has read a senior's decision. */
export async function markSeen(actor: Actor, id: string): Promise<void> {
  if (!(await review(actor)).answered.some((x) => x.decision.id === id)) throw new DecisionError("Бараа олдсонгүй.", 404);
  await seeEvents(actor.companyId, id);
}

export const askClient = (actor: Actor, id: string, text: string) => {
  if (!can(actor.role, "review")) throw forbidden();
  return askAbout(actor, id, text);
};

/** One saved code as the staff's history shows it. */
export type HistoryRow = {
  id: string;
  at: string;
  description: string;
  code: string;
  nat: string | null;
  /** What was sent before it was corrected, and why. */
  from: string | null;
  why: ChangeReason | null;
  /** The AI's code, when a person chose another. */
  ai: string | null;
  state: "done" | "broker" | "senior";
  by: string;
  checkedBy: string | null;
  checkedAt: string | null;
  note: string | null;
  ship: { id: string; name: string } | null;
  /** The client company it was for. */
  client: string | null;
};
export const HISTORY_ROWS = 1000;

export async function historyRows(actor: Actor, ws: Workspace = ALL): Promise<HistoryRow[]> {
  if (!can(actor.role, "history") || actor.role === "client") throw forbidden();
  const [rows, events, ships] = await Promise.all([listRows(actor, undefined, HISTORY_ROWS, ws), listEvents(actor.companyId), can(actor, "queue") ? threads(actor) : ({} as Record<string, Thread>)]);
  const last = new Map<string, EventKind>();
  for (const e of events) if (!last.has(e.decision_id)) last.set(e.decision_id, e.kind);
  return rows.map((d) => ({
    id: d.id,
    at: d.created_at,
    description: d.description,
    code: d.chosen_code,
    nat: natFor(d.chosen_code, d.nat_code),
    from: d.changed_from ?? null,
    why: d.change_reason ?? null,
    ai: d.changed ? d.suggested_code : null,
    state: d.status !== "review" ? "done" : holderOf(d.submitted_role ?? "broker", last.get(d.id)),
    by: d.created_by_name ?? "",
    checkedBy: d.resolved_by_name ?? null,
    checkedAt: d.resolved_at,
    note: d.note,
    ship: ships[d.id] ? { id: ships[d.id].shipId, name: ships[d.id].shipName } : null,
    client: d.client_name ?? null,
  }));
}
