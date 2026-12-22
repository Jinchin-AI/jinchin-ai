// A shipment as the company sees it: products with their codes, where it stands, and what is still needed.
// Prices are not part of it; they stay in the browser that read the invoice (draft.ts).
import type { Paper } from "./papers";
import { can, type Role } from "./roles";

export const SHIPMENT_STATUSES = ["new", "checking", "waiting", "declared", "released"] as const;
export type ShipmentStatus = (typeof SHIPMENT_STATUSES)[number];

export const SHIPMENT_LABEL: Record<ShipmentStatus, string> = {
  new: "Шинэ",
  checking: "Шалгаж байна",
  waiting: "Мэдээлэл хүлээж байна",
  declared: "Мэдүүлсэн",
  released: "Гаалиас гарсан",
};

export const isShipmentStatus = (v: unknown): v is ShipmentStatus => (SHIPMENT_STATUSES as readonly unknown[]).includes(v);

/** One product as the invoice page sends it. */
export type ShipmentLine = {
  /** The saved code it belongs to; null when none was saved (still open, or approved in an earlier invoice). */
  decision: string | null;
  description: string;
  code: string;
  nat: string | null;
  /** Not settled when it was sent. */
  open: boolean;
  /** Set by the server on a line that joined the shipment later: the invoice it came with and who saved its code. */
  invoice?: { id: string; name: string };
  by?: string;
};

export type ShipmentItem = Pick<ShipmentLine, "description" | "code" | "nat"> & {
  checking: boolean;
  /** For staff: a senior has it. */
  senior?: boolean;
  /** For those who check codes: its saved code, to open it in the review. */
  decision?: string;
  /** The later invoice it came with. */
  invoice?: string;
};

/** Something the client is asked for: an answer, or a paper. */
export type Need = {
  id: string;
  kind: "question" | "document";
  text: string;
  /** The product a question is about; null when it is about the whole shipment. */
  about: string | null;
  /** The client said a paper was sent; staff have not confirmed it arrived. */
  told: boolean;
  /** When it was asked. */
  at: string;
};

export type ShipmentSummary = {
  id: string;
  name: string;
  status: ShipmentStatus;
  products: number;
  /** Products whose code is not settled yet. */
  checking: number;
  /** For staff: of those, how many wait for a declarant and how many for a senior. The rest have no saved code yet. */
  toCheck: number;
  withSenior: number;
  /** For staff: codes a senior sent back or settled that the declarant has not dealt with. */
  seniorSaid: number;
  /** Papers asked for and not received. */
  missing: string[];
  /** Open questions and missing papers, oldest first. The shipment waits for these. */
  needs: Need[];
  /** Answers from the client that nobody from the company has marked as read. */
  answers: number;
  /** Of those, answers about the whole shipment, not about one product: a coordinator deals with them. */
  shipAnswers: number;
  /** For staff: the papers a shipment usually needs. */
  papers: Paper[];
  /** For staff: the day it has to be finished, "2026-12-24". */
  due: string | null;
  clientId: string | null;
  clientName: string | null;
  assignedTo: string | null;
  assignedName: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  /** When each status was last set. Shipments from before this was recorded have none. */
  statusAt: Partial<Record<ShipmentStatus, string>>;
  /** The last thing a client wrote, if nobody from the company has written since. */
  unanswered: string | null;
};

export type ShipmentMessage = {
  id: string;
  kind: "message" | "document" | "question" | "answer";
  text: string;
  by: string;
  mine: boolean;
  at: string;
  /** A paper received, a question closed, an answer read. */
  done: boolean;
  /** The product a question is about, by its place in `items`. */
  line: number | null;
  /** The question or paper an answer belongs to. */
  replyTo: string | null;
};

/** One thing that happened to a shipment, for staff. */
export type Activity = { id: string; at: string; by: string; what: string; text?: string };

export type ShipmentDetail = ShipmentSummary & { items: ShipmentItem[]; messages: ShipmentMessage[]; /** Newest first; empty for a client. */ activity: Activity[] };

/** Whether this person may move it along: a declarant works on their own shipments and on those nobody has. */
export const worksOn = (me: { id: string; role: string }, s: { assignedTo: string | null }) => me.role !== "broker" || !s.assignedTo || s.assignedTo === me.id;

/**
 * The statuses this person may set next. Declaring to customs is said by those who approve codes; a coordinator moves it
 * along before that, and says that a declared shipment has left customs.
 */
export function statusesFor(role: Role, now: ShipmentStatus): ShipmentStatus[] {
  if (!can(role, "track")) return [];
  if (can(role, "approve")) return [...SHIPMENT_STATUSES];
  return now === "released" ? ["released"] : now === "declared" ? ["declared", "released"] : ["new", "checking", "waiting"];
}

/** What still waits for the client; a paper they said they sent waits for the company. */
export const asksClient = (s: Pick<ShipmentSummary, "needs">): Need[] => s.needs.filter((n) => !n.told);

export type Step = { label: string; state: "done" | "now" | "next"; at: string | null; note: string | null };

/** Where a shipment stands, as four steps. Dates are shown only when they were recorded. */
export function progress(s: Pick<ShipmentSummary, "status" | "products" | "checking" | "needs" | "assignedTo" | "createdAt" | "statusAt">): Step[] {
  const ready = `${s.products - s.checking} / ${s.products} код бэлэн`;
  const settled = s.needs.length === 0 && s.checking === 0;
  /** The step it is at; past the last one when everything is done. */
  const at = s.status === "released" ? 4 : s.status === "declared" ? 3 : settled ? 2 : 1;
  const codes =
    s.needs.length > 0
      ? `${ready}. ${asksClient(s).length > 0 ? "Хариу хүлээж байна." : "Ирсэн бичиг баримтыг шалгаж байна."}`
      : s.assignedTo
        ? ready
        : `${ready}. Мэдүүлэгч хараахан аваагүй.`;
  const steps = [
    { done: "Илгээсэн", todo: "Илгээх", at: s.createdAt, now: null },
    { done: "Код шалгасан", todo: "Код шалгах", at: null, now: codes },
    { done: "Гаальд мэдүүлсэн", todo: "Гаальд мэдүүлэх", at: s.statusAt.declared ?? null, now: "Бүх код бэлэн. Мэдүүлэг бэлдэж байна." },
    { done: "Гаалиас гарсан", todo: "Гаалиас гарах", at: s.statusAt.released ?? null, now: "Мэдүүлсэн. Гаалиас гарахыг хүлээж байна." },
  ];
  return steps.map((x, i) => ({
    label: i < at ? x.done : x.todo,
    state: i < at ? "done" : i === at ? "now" : "next",
    at: i < at ? x.at : null,
    note: i === at ? x.now : null,
  }));
}

/**
 * For the browser: registers the invoice on screen as a shipment, or updates it. Whoever may not approve codes
 * sends theirs along (`rows`) and may add a `note`: the server takes all of it as one submission, and only once.
 */
export async function sendShipment(s: { id: string; name: string; lines: ShipmentLine[]; rows?: unknown[]; note?: string; /** Whose goods, chosen by staff. */ clientId?: string | null; /** The shipment this invoice joins, instead of a new one. */ into?: string }): Promise<void> {
  let res: Response;
  try {
    res = await fetch("/api/shipments", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(s),
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    throw new Error("Сервертэй холбогдож чадсангүй.");
  }
  if (!res.ok) throw new Error(((await res.json().catch(() => null)) as { detail?: string } | null)?.detail ?? "Сервер хүлээж авсангүй.");
}
