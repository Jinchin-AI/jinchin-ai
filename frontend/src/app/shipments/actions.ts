"use server";
import { refresh } from "next/cache";
import { isShipmentStatus } from "@/lib/shipment";
import { audit } from "@/lib/server/audit";
import { requireUser, type SessionUser } from "@/lib/server/auth";
import { DecisionError } from "@/lib/server/decisions-store";
import { addMessage, answer, ask, askPapers, assignTo, markRead, setClient, setDue, setPaper, setReceived, setStatus } from "@/lib/server/shipments-store";
import { isPaperKey, paperLabel, type PaperKey, type PaperMark } from "@/lib/papers";
import { getUser } from "@/lib/server/users";

/** text: what was typed, given back when it could not be sent. */
export type ShipmentState = { error?: string; done?: string; text?: string } | undefined;

// Who may do what is decided in shipments-store.ts, for every one of these.
async function run(work: (me: SessionUser) => Promise<ShipmentState>): Promise<ShipmentState> {
  const me = await requireUser();
  try {
    const out = await work(me);
    refresh();
    return out;
  } catch (e) {
    if (e instanceof DecisionError) return { error: e.message };
    throw e;
  }
}

const nameOf = async (id: string | null) => (id ? ((await getUser(id))?.name ?? "") : "сонгоогүй");
const page = (id: string) => `/shipments/${id}`;

export async function statusAction(id: string, status: string): Promise<ShipmentState> {
  return run(async (me) => {
    const ship = await setStatus(me, id, status);
    if (isShipmentStatus(status)) await audit(me, "status", ship.name, { from: ship.from, to: status, ref: page(id) });
    return { done: "Төлөв хадгалагдлаа." };
  });
}

/** An empty id takes the person off. */
export async function assignAction(id: string, userId: string): Promise<ShipmentState> {
  return run(async (me) => {
    const ship = await assignTo(me, id, userId || null);
    await audit(me, "assign", ship.name, { from: ship.from, to: await nameOf(userId || null), ref: page(id) });
    return { done: "Мэдүүлэгч хадгалагдлаа." };
  });
}

export async function clientAction(id: string, userId: string): Promise<ShipmentState> {
  return run(async (me) => {
    const ship = await setClient(me, id, userId || null);
    await audit(me, "client", ship.name, { from: ship.from, to: await nameOf(userId || null), ref: page(id) });
    return { done: "Харилцагч хадгалагдлаа." };
  });
}

/** An empty day takes the deadline off. */
export async function dueAction(id: string, due: string): Promise<ShipmentState> {
  return run(async (me) => {
    const ship = await setDue(me, id, due || null);
    await audit(me, "due", ship.name, { from: ship.from, to: due || "хугацаагүй", ref: page(id) });
    return { done: due ? "Хугацаа хадгалагдлаа." : "Хугацааг арилгалаа." };
  });
}

const MARK: Record<PaperMark, string> = { in: "ирсэн", off: "хэрэггүй", none: "тэмдэглэгээг арилгасан" };

export async function paperAction(id: string, key: PaperKey, mark: PaperMark): Promise<ShipmentState> {
  return run(async (me) => {
    const ship = await setPaper(me, id, key, mark);
    if (isPaperKey(key)) await audit(me, "papers", `${ship}: ${paperLabel(key)}`, { to: MARK[mark], ref: page(id) });
    return {};
  });
}

export async function askPapersAction(id: string, keys: PaperKey[]): Promise<ShipmentState> {
  return run(async (me) => {
    const n = await askPapers(me, id, keys);
    return { done: n > 0 ? `${n} бичиг баримт хүслээ.` : "Энэ баримтыг аль хэдийн хүссэн байна." };
  });
}

export async function receivedAction(id: string, messageId: string, received: boolean): Promise<ShipmentState> {
  return run(async (me) => {
    await setReceived(me, id, messageId, received);
    return {};
  });
}

export async function messageAction(_: ShipmentState, form: FormData): Promise<ShipmentState> {
  const kind = form.get("kind") === "document" ? "document" : "message";
  const text = String(form.get("text") ?? "");
  const out = await run(async (me) => {
    await addMessage(me, String(form.get("id") ?? ""), kind, text);
    return { done: kind === "document" ? "Бичиг баримт хүслээ." : "Илгээлээ." };
  });
  return out?.error ? { ...out, text } : out;
}

/** Staff ask the client; `line` is empty when it is about the whole shipment. */
export async function askAction(_: ShipmentState, form: FormData): Promise<ShipmentState> {
  const text = String(form.get("text") ?? "");
  const line = String(form.get("line") ?? "");
  const out = await run(async (me) => {
    await ask(me, String(form.get("id") ?? ""), line === "" ? null : Number(line), text);
    return { done: "Асуултыг харилцагчид илгээлээ." };
  });
  return out?.error ? { ...out, text } : out;
}

export async function answerAction(_: ShipmentState, form: FormData): Promise<ShipmentState> {
  const text = String(form.get("text") ?? "");
  const out = await run(async (me) => {
    await answer(me, String(form.get("id") ?? ""), String(form.get("message") ?? ""), text);
    return { done: "Хариуг илгээлээ." };
  });
  return out?.error ? { ...out, text } : out;
}

export async function readAction(id: string, messageId: string): Promise<ShipmentState> {
  return run(async (me) => {
    await markRead(me, id, messageId);
    return {};
  });
}
