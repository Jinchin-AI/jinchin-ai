// A coordinator's work: everything waiting for them on a shipment or a quote, as one list with one button each.
import { daysLeft, dueState, dueText } from "./due";
import { notAsked } from "./papers";
import { expired, type QuoteSummary } from "./quote";
import type { ShipmentSummary } from "./shipment";

/** In the order they are dealt with. */
export const TODO_KINDS = ["late", "reply", "setup", "papers", "quote"] as const;
export type TodoKind = (typeof TODO_KINDS)[number];
export type Todo = { kind: TodoKind; label: string; /** What the button says when this comes first. */ button: string; /** Can wait until everything else is done. */ minor?: boolean };
export type Task = {
  id: string;
  what: "ship" | "quote";
  name: string;
  client: string | null;
  href: string;
  /** A shipment's deadline or a quote's last day. */
  due: string | null;
  since: string;
  /** The first is what the button does. */
  todos: Todo[];
  /** A shipment nobody works on yet. */
  unassigned: boolean;
};

/** Days without a word from the client after which a paper is worth a reminder. */
const REMIND = 3;
const days = (at: string, now: number) => Math.floor((now - Date.parse(at)) / 86_400_000);
const names = (l: string[]) => (l.length > 2 ? `${l.slice(0, 2).join(", ")} ба өөр ${l.length - 2}` : l.join(", "));

export function shipTodos(s: ShipmentSummary, now: number): Todo[] {
  if (s.status === "released") return s.unanswered ? [{ kind: "reply", label: `Мессеж: «${s.unanswered}»`, button: "Хариулах" }] : [];
  const out: Todo[] = [];
  const add = (kind: TodoKind, label: string, button: string) => out.push({ kind, label, button });
  const due = dueState(s, now);
  if (due === "late" || due === "soon") add("late", `Хугацаа: ${dueText(s.due!, now)}`, "Нээх");
  if (s.unanswered) add("reply", `Мессеж: «${s.unanswered}»`, "Хариулах");
  if (s.shipAnswers > 0) add("reply", `Асуултад хариулсан: ${s.shipAnswers}`, "Үзэх");
  if (!s.clientId && !s.clientName) add("setup", "Харилцагч сонгоогүй", "Сонгох");
  if (!s.assignedTo) add("setup", "Мэдүүлэгч хуваарилаагүй", "Хуваарилах");
  if (s.status !== "declared") {
    const told = s.papers.filter((p) => p.state === "told").length + s.needs.filter((n) => n.kind === "document" && n.told && !s.papers.some((p) => p.messageId === n.id)).length;
    if (told > 0) add("papers", `Ирсэн гэсэн ${told} баримтыг шалгах`, "Шалгах");
    const none = notAsked(s.papers);
    if (none.length > 0) add("papers", `Хүсээгүй баримт: ${names(none.map((p) => p.label))}`, "Баримт хүсэх");
    const slow = s.needs.filter((n) => n.kind === "document" && !n.told && days(n.at, now) >= REMIND);
    if (slow.length > 0) add("papers", `${days(slow[0].at, now)} өдөр ирээгүй: ${names(slow.map((n) => n.text))}`, "Сануулах");
    if (!s.due) out.push({ kind: "setup", label: "Дуусгах хугацаа тавиагүй", button: "Хугацаа тавих", minor: true });
  }
  return out;
}

export function quoteTodos(x: QuoteSummary, now: number): Todo[] {
  const one = (label: string, button: string): Todo[] => [{ kind: "quote", label, button }];
  if (x.status === "accepted" && !x.shipmentId) return one("Зөвшөөрсөн санал: ачаа үүсгэх", "Ачаа үүсгэх");
  if (x.status === "draft") return one("Ноорог саналыг дуусгах", "Үргэлжлүүлэх");
  if (expired(x, now)) return one("Саналын хугацаа дууссан: хариуг лавлах", "Нээх");
  if (x.status === "sent" && x.validUntil && daysLeft(x.validUntil, now) <= 2) return one(`Саналын хариуг лавлах: ${dueText(x.validUntil, now)}`, "Нээх");
  return [];
}

const weight = (d: Todo) => (d.minor ? TODO_KINDS.length : TODO_KINDS.indexOf(d.kind));
const rank = (t: Task) => weight(t.todos[0]);

/** The most pressing first; among equals the nearest deadline, then what has waited longest. */
export function tasksOf(ships: ShipmentSummary[], quotes: QuoteSummary[], now: number): Task[] {
  const all: Task[] = [
    ...ships.map((s): Task => ({ id: s.id, what: "ship", name: s.name, client: s.clientName, href: `/shipments/${s.id}`, due: s.due, since: s.updatedAt, todos: shipTodos(s, now), unassigned: !s.assignedTo && s.status !== "released" })),
    ...quotes.map((x): Task => ({ id: x.id, what: "quote", name: x.number, client: x.clientName || null, href: `/quotes/${x.id}`, due: x.status === "sent" ? x.validUntil : null, since: x.updatedAt, todos: quoteTodos(x, now), unassigned: false })),
  ];
  return all
    .filter((t) => t.todos.length > 0)
    .map((t) => ({ ...t, todos: t.todos.toSorted((a, b) => weight(a) - weight(b)) }))
    .sort((a, b) => rank(a) - rank(b) || (a.due ?? "9999").localeCompare(b.due ?? "9999") || Date.parse(a.since) - Date.parse(b.since));
}

/** Who can be given a shipment, with how many open ones each has: declarants first, the freest first. */
export type Declarant = { id: string; name: string; open: number };
export function declarantsOf(users: { id: string; name: string; role?: string | null; active: boolean }[], ships: Pick<ShipmentSummary, "assignedTo" | "status">[]): Declarant[] {
  const of = Map.groupBy(ships.filter((s) => s.status !== "released"), (s) => s.assignedTo);
  return users
    .filter((u) => u.active && (u.role === "broker" || u.role === "senior"))
    .map((u) => ({ id: u.id, name: u.name, open: of.get(u.id)?.length ?? 0, first: u.role === "broker" ? 0 : 1 }))
    .sort((a, b) => a.first - b.first || a.open - b.open)
    .map(({ id, name, open }) => ({ id, name, open }));
}
