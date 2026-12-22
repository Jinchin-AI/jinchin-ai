// A company's shipments, their messages and paper requests. Every call is scoped to the actor's company and role.
// The rules live here once; the rows live in Supabase on the live site, or in the local SQLite file.
import { createHash, randomUUID } from "node:crypto";
import { memoryKey } from "../memory";
import { ESCALATE_REASON } from "../review-reasons";
import { can, holderOf, isRole, type Role } from "../roles";
import {
  isShipmentStatus,
  SHIPMENT_LABEL,
  statusesFor,
  worksOn,
  type Activity,
  type Need,
  type ShipmentDetail,
  type ShipmentLine,
  type ShipmentStatus,
  type ShipmentSummary,
} from "../shipment";
import { getDb } from "./db";
import { natFor } from "./nat-codes";
import { isDay } from "../due";
import { checklist, isPaperKey, paperKey, paperLabel, type PaperMarks } from "../papers";
import { ALL, DecisionError, listEvents, mineOf, saveRows, scope, workspaceOf, type Actor, type DecisionEvent, type Mine, type Workspace } from "./decisions-store";
import { assertStorage, q, remote, rest } from "./rest";
import { clientLabel, listClients, listUsers, type User } from "./users";

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_LINES = 500;
const MAX_LIST = 200;
const MAX_TEXT = 1000;

type Ship = {
  id: string;
  company_id: string;
  created_by: string;
  /** The person at the client company whom staff deal with. */
  client_id: string | null;
  /** The client company it belongs to: all its people see it, also after the person above has moved elsewhere. */
  workspace_id: string | null;
  assigned_to: string | null;
  name: string;
  status: ShipmentStatus;
  lines: ShipmentLine[];
  due: string | null;
  papers: PaperMarks;
  created_at: string;
  updated_at: string;
};
type Msg = {
  id: string;
  company_id: string;
  shipment_id: string;
  user_id: string;
  /** status, assigned, invoice: the text is the status set, the declarant's id, the name of an invoice that joined. */
  kind: "message" | "document" | "question" | "answer" | "status" | "assigned" | "invoice";
  text: string;
  /** Of a question: the product, by its place in the shipment's lines. */
  line: number | null;
  /** Of an answer: the question or paper it belongs to. */
  reply_to: string | null;
  created_at: string;
  done_at: string | null;
};
type Patch = Partial<Pick<Ship, "name" | "lines" | "status" | "assigned_to" | "client_id" | "workspace_id" | "due" | "papers">>;
type Code = { id: string; chosen_code: string; nat_code: string | null; status: string };
type Saved = Code & { description: string; created_at: string };

type Repo = {
  /** `of`: a client user's, or one workspace (null: the brokerage's own work); all without it. */
  list(companyId: string, of?: Mine | { workspace: string | null | undefined }): Promise<Ship[]>;
  get(id: string): Promise<Ship | null>;
  insert(s: Ship): Promise<void>;
  patch(id: string, p: Patch & { updated_at: string }): Promise<void>;
  /** As patch, but only while the row is as it was read; false when someone changed it meanwhile. */
  patchIf(s: Ship, p: Patch & { updated_at: string }): Promise<boolean>;
  /** Gives it to a declarant if nobody has it. */
  take(id: string, userId: string): Promise<boolean>;
  /** The shipment a saved code belongs to. */
  byDecision(companyId: string, decision: string): Promise<Ship | null>;
  /** Newest first; all of the company's recent ones, or only those of some shipments. */
  messages(companyId: string, shipmentIds?: string[]): Promise<Msg[]>;
  addMessage(m: Msg): Promise<void>;
  /** Of a paper or a question. */
  setDone(id: string, shipmentId: string, doneAt: string | null): Promise<void>;
  /** Marks the answers to a question or paper as read. */
  readAnswers(shipmentId: string, replyTo: string, doneAt: string): Promise<void>;
  /** The company's codes still in review, with the role that sent each. */
  inReview(companyId: string): Promise<Map<string, Role>>;
  /** Codes saved by `userId`, or in the workspace, among `ids`. */
  codes(companyId: string, userId: string, workspace: string | null, ids: string[]): Promise<Code[]>;
  /** Everything of a client user's workspace, newest first; for staff, what they saved themselves. */
  saved(companyId: string, of: Mine): Promise<Saved[]>;
  /** Puts codes saved by `userId` in a workspace. */
  stamp(companyId: string, userId: string, workspace: string | null, ids: string[]): Promise<void>;
};

const senders = (rows: Record<string, unknown>[]) => new Map(rows.map((r) => [String(r.id), isRole(r.submitted_role) ? r.submitted_role : "broker"] as const));

/** Lists and marks are kept as text there; column names come from the Patch type, never from a request. */
const toShip = (r: Record<string, unknown>) => ({ ...r, lines: JSON.parse(String(r.lines)), papers: JSON.parse(String(r.papers)) }) as unknown as Ship;
const cells = (p: Patch) => {
  const set = Object.entries(p).filter(([, v]) => v !== undefined);
  return { sql: set.map(([k]) => `${k} = ?`).join(", "), values: set.map(([, v]) => (v !== null && typeof v === "object" ? JSON.stringify(v) : v)) };
};

const sqlite: Repo = {
  async list(companyId, of) {
    const [own, args]: [string, string[]] = !of
      ? ["", []]
      : "userId" in of
        ? ["AND (workspace_id = ? OR (workspace_id IS NULL AND (client_id = ? OR (client_id IS NULL AND created_by = ?))))", [of.clientId ?? "", of.userId, of.userId]]
        : of.workspace === undefined
          ? ["", []]
          : of.workspace === null
            ? ["AND workspace_id IS NULL", []]
            : ["AND workspace_id = ?", [of.workspace]];
    return getDb()
      .prepare(`SELECT * FROM shipments WHERE company_id = ? ${own} ORDER BY updated_at DESC LIMIT ${MAX_LIST}`)
      .all(companyId, ...args)
      .map(toShip);
  },
  async get(id) {
    const r = getDb().prepare("SELECT * FROM shipments WHERE id = ?").get(id);
    return r ? toShip(r) : null;
  },
  async insert(s) {
    getDb()
      .prepare("INSERT INTO shipments (id, company_id, created_by, client_id, workspace_id, assigned_to, name, status, lines, due, papers, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .run(s.id, s.company_id, s.created_by, s.client_id, s.workspace_id, s.assigned_to, s.name, s.status, JSON.stringify(s.lines), s.due, JSON.stringify(s.papers), s.created_at, s.updated_at);
  },
  async patch(id, p) {
    const set = cells(p);
    getDb().prepare(`UPDATE shipments SET ${set.sql} WHERE id = ?`).run(...set.values, id);
  },
  async patchIf(s, p) {
    const set = cells(p);
    const r = getDb().prepare(`UPDATE shipments SET ${set.sql} WHERE id = ? AND updated_at = ?`).run(...set.values, s.id, s.updated_at);
    return Number(r.changes) > 0;
  },
  async take(id, userId) {
    return Number(getDb().prepare("UPDATE shipments SET assigned_to = ? WHERE id = ? AND assigned_to IS NULL").run(userId, id).changes) > 0;
  },
  async byDecision(companyId, decision) {
    const r = getDb().prepare("SELECT * FROM shipments WHERE company_id = ? AND instr(lines, ?) > 0 ORDER BY created_at LIMIT 1").get(companyId, `"decision":"${decision}"`);
    return r ? toShip(r) : null;
  },
  async messages(companyId, ids) {
    if (ids?.length === 0) return [];
    return getDb()
      .prepare(`SELECT * FROM shipment_messages WHERE company_id = ? ${ids ? `AND shipment_id IN (${ids.map(() => "?").join(",")})` : ""} ORDER BY created_at DESC, rowid DESC LIMIT 1000`)
      .all(companyId, ...(ids ?? [])) as unknown as Msg[];
  },
  async addMessage(m) {
    getDb()
      .prepare("INSERT INTO shipment_messages (id, company_id, shipment_id, user_id, kind, text, line, reply_to, created_at, done_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .run(m.id, m.company_id, m.shipment_id, m.user_id, m.kind, m.text, m.line, m.reply_to, m.created_at, m.done_at);
  },
  async setDone(id, shipmentId, doneAt) {
    getDb().prepare("UPDATE shipment_messages SET done_at = ? WHERE id = ? AND shipment_id = ? AND kind IN ('document','question')").run(doneAt, id, shipmentId);
  },
  async readAnswers(shipmentId, replyTo, doneAt) {
    getDb().prepare("UPDATE shipment_messages SET done_at = ? WHERE shipment_id = ? AND reply_to = ? AND kind = 'answer' AND done_at IS NULL").run(doneAt, shipmentId, replyTo);
  },
  async inReview(companyId) {
    return senders(getDb().prepare("SELECT id, submitted_role FROM decisions WHERE company_id = ? AND status = 'review'").all(companyId));
  },
  async codes(companyId, userId, workspace, ids) {
    if (ids.length === 0) return [];
    return getDb()
      .prepare(`SELECT id, chosen_code, nat_code, status FROM decisions WHERE company_id = ? AND (user_id = ? OR client_id = ?) AND id IN (${ids.map(() => "?").join(",")})`)
      .all(companyId, userId, workspace, ...ids) as unknown as Code[];
  },
  async saved(companyId, of) {
    return getDb()
      .prepare(`SELECT id, description, chosen_code, nat_code, status, created_at FROM decisions WHERE company_id = ? AND ${of.clientId ? "(client_id = ? OR (client_id IS NULL AND user_id = ?))" : "user_id = ?"} ORDER BY created_at DESC, rowid DESC LIMIT 1000`)
      .all(companyId, ...(of.clientId ? [of.clientId] : []), of.userId) as unknown as Saved[];
  },
  async stamp(companyId, userId, workspace, ids) {
    if (ids.length === 0) return;
    getDb().prepare(`UPDATE decisions SET client_id = ? WHERE company_id = ? AND user_id = ? AND id IN (${ids.map(() => "?").join(",")})`).run(workspace, companyId, userId, ...ids);
  },
};

/** Ids in parts, so an address stays short. */
const inParts = (ids: string[]) => Array.from({ length: Math.ceil(ids.length / 80) }, (_, i) => ids.slice(i * 80, (i + 1) * 80));

const supabase: Repo = {
  async list(companyId, of) {
    let own = "";
    if (of && "userId" in of) {
      const person = `and(workspace_id.is.null,client_id.eq.${q(of.userId)}),and(workspace_id.is.null,client_id.is.null,created_by.eq.${q(of.userId)})`;
      own = `&or=(${of.clientId ? `workspace_id.eq.${q(of.clientId)},` : ""}${person})`;
    } else if (of && of.workspace !== undefined) own = of.workspace === null ? "&workspace_id=is.null" : `&workspace_id=eq.${q(of.workspace)}`;
    return rest<Ship[]>(`app_shipments?company_id=eq.${q(companyId)}${own}&select=*&order=updated_at.desc&limit=${MAX_LIST}`);
  },
  async get(id) {
    const [r] = await rest<Ship[]>(`app_shipments?id=eq.${q(id)}&select=*`);
    return r ?? null;
  },
  async insert(s) {
    await rest("app_shipments", { method: "POST", body: s, prefer: "return=minimal" });
  },
  async patch(id, p) {
    await rest(`app_shipments?id=eq.${q(id)}`, { method: "PATCH", body: p, prefer: "return=minimal" });
  },
  async patchIf(s, p) {
    return (await rest<unknown[]>(`app_shipments?id=eq.${q(s.id)}&updated_at=eq.${q(s.updated_at)}&select=id`, { method: "PATCH", body: p, prefer: "return=representation" })).length > 0;
  },
  async take(id, userId) {
    return (await rest<unknown[]>(`app_shipments?id=eq.${q(id)}&assigned_to=is.null&select=id`, { method: "PATCH", body: { assigned_to: userId }, prefer: "return=representation" })).length > 0;
  },
  async byDecision(companyId, decision) {
    const [r] = await rest<Ship[]>(`app_shipments?company_id=eq.${q(companyId)}&lines=cs.${q(JSON.stringify([{ decision }]))}&select=*&order=created_at&limit=1`);
    return r ?? null;
  },
  async messages(companyId, ids) {
    const get = (own: string) => rest<Msg[]>(`app_shipment_messages?company_id=eq.${q(companyId)}${own}&select=*&order=created_at.desc&limit=1000`);
    return ids ? (await Promise.all(inParts(ids).map((p) => get(`&shipment_id=in.(${p.map(q).join(",")})`)))).flat() : get("");
  },
  async addMessage(m) {
    await rest("app_shipment_messages", { method: "POST", body: m, prefer: "return=minimal" });
  },
  async setDone(id, shipmentId, doneAt) {
    await rest(`app_shipment_messages?id=eq.${q(id)}&shipment_id=eq.${q(shipmentId)}&kind=in.(document,question)`, {
      method: "PATCH",
      body: { done_at: doneAt },
      prefer: "return=minimal",
    });
  },
  async readAnswers(shipmentId, replyTo, doneAt) {
    await rest(`app_shipment_messages?shipment_id=eq.${q(shipmentId)}&reply_to=eq.${q(replyTo)}&kind=eq.answer&done_at=is.null`, {
      method: "PATCH",
      body: { done_at: doneAt },
      prefer: "return=minimal",
    });
  },
  async inReview(companyId) {
    return senders(await rest<Record<string, unknown>[]>(`app_decisions?company_id=eq.${q(companyId)}&status=eq.review&select=id,submitted_role&order=created_at.desc&limit=1000`));
  },
  async codes(companyId, userId, workspace, ids) {
    const who = workspace ? `or=(user_id.eq.${q(userId)},client_id.eq.${q(workspace)})` : `user_id=eq.${q(userId)}`;
    const found = await Promise.all(
      inParts(ids).map((p) => rest<Code[]>(`app_decisions?company_id=eq.${q(companyId)}&${who}&id=in.(${p.join(",")})&select=id,chosen_code,nat_code,status`)),
    );
    return found.flat();
  },
  async saved(companyId, of) {
    const who = of.clientId ? `or=(client_id.eq.${q(of.clientId)},and(client_id.is.null,user_id.eq.${q(of.userId)}))` : `user_id=eq.${q(of.userId)}`;
    return rest<Saved[]>(`app_decisions?company_id=eq.${q(companyId)}&${who}&select=id,description,chosen_code,nat_code,status,created_at&order=created_at.desc,seq.desc&limit=1000`);
  },
  async stamp(companyId, userId, workspace, ids) {
    for (const p of inParts(ids)) await rest(`app_decisions?company_id=eq.${q(companyId)}&user_id=eq.${q(userId)}&id=in.(${p.join(",")})`, { method: "PATCH", body: { client_id: workspace }, prefer: "return=minimal" });
  },
};

function repo(): Repo {
  assertStorage();
  return remote() ? supabase : sqlite;
}

const bad = (what: string) => new DecisionError(`Буруу мэдээлэл: ${what}`, 422);
const forbidden = () => new DecisionError("Энэ үйлдлийг хийх эрхгүй байна.", 403);

function cleanLine(v: unknown): ShipmentLine {
  const o = (v ?? {}) as Record<string, unknown>;
  const description = typeof o.description === "string" ? o.description.trim() : "";
  if (!description || description.length > 2000) throw bad("барааны нэр");
  if (typeof o.code !== "string" || !/^\d{6}$/.test(o.code)) throw bad("код");
  if (o.nat != null && (typeof o.nat !== "string" || !/^\d{8}$/.test(o.nat))) throw bad("8 оронтой код");
  if (o.decision != null && (typeof o.decision !== "string" || !ID.test(o.decision))) throw bad("бараа");
  return { decision: (o.decision as string | null) ?? null, description, code: o.code, nat: natFor(o.code, o.nat as string | null), open: o.open === true };
}

/** The shipment, if this person may see it: anyone in the brokerage, but a client only those of their company. */
async function find(actor: Actor, id: string): Promise<Ship> {
  const s = ID.test(id) ? await repo().get(id) : null;
  const own = !!s && (s.workspace_id ? s.workspace_id === actor.clientId : (s.client_id ?? s.created_by) === actor.id);
  if (!s || s.company_id !== actor.companyId || (actor.role === "client" && !own)) throw new DecisionError("Ачаа олдсонгүй.", 404);
  return s;
}

const now = () => new Date().toISOString();

/** Refuses a declarant who would work on a colleague's shipment. Everyone else who may track, may. */
async function mayWork(actor: Actor, s: Ship): Promise<void> {
  if (worksOn(actor, { assignedTo: s.assigned_to })) return;
  const name = (await byId(actor.companyId)).get(s.assigned_to!)?.name;
  throw new DecisionError(`Энэ ачааг ${name ?? "өөр мэдүүлэгч"} хариуцаж байна.`, 403);
}

/** A declarant who starts on a shipment nobody has becomes the one who works on it. */
async function begin(actor: Actor, s: Ship): Promise<void> {
  await mayWork(actor, s);
  if (actor.role !== "broker" || s.assigned_to) return;
  if (!(await repo().take(s.id, actor.id))) return mayWork(actor, (await repo().get(s.id)) ?? s);
  await write(actor, s.id, { kind: "assigned", text: actor.id });
}

/** The shipment of a saved code, once it is certain this person may work on it; null when it belongs to none. */
export async function workplace(actor: Actor, decision: string): Promise<{ begin: () => Promise<void> } | null> {
  const s = ID.test(decision) ? await repo().byDecision(actor.companyId, decision) : null;
  if (!s) return null;
  await mayWork(actor, s);
  return { begin: () => begin(actor, s) };
}

/** The same id for the same product of the same shipment, so sending again after an error adds nothing twice. */
function rowId(shipId: string, line: number, l: ShipmentLine): string {
  const h = createHash("sha256").update([shipId, line, l.code, l.nat].join("|")).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/**
 * The lines of someone who cannot approve codes. What the browser says about a line is not believed: it is settled
 * only if this person's (or their company's) saved code is, or if exactly this product was approved for them with exactly this code.
 * Any other line is sent to a declarant here, so a shipment never shows a code as ready that nobody checked.
 */
async function backed(actor: Actor, shipId: string, lines: ShipmentLine[], rows: unknown, ws: Workspace): Promise<ShipmentLine[]> {
  if (Array.isArray(rows) && rows.length > 0) await saveRows(actor, rows, ws);
  const saved = await repo().saved(actor.companyId, mineOf(actor));
  const mine = new Map(saved.map((d) => [d.id, d]));
  const approved = new Map<string, Saved>();
  for (const d of saved) if (d.status !== "review" && !approved.has(memoryKey(d.description))) approved.set(memoryKey(d.description), d);
  const extra: { id: string; description: string; suggested_code: string; chosen_code: string; status: "review"; candidates: []; nat_code: string | null }[] = [];
  const out = lines.map((l, i): ShipmentLine => {
    const own = l.decision ? mine.get(l.decision) : undefined;
    if (own && memoryKey(own.description) === memoryKey(l.description)) return { ...l, open: own.status === "review" };
    const before = approved.get(memoryKey(l.description));
    if (before && before.chosen_code === l.code && before.nat_code === l.nat) return { ...l, decision: before.id, open: false };
    const id = rowId(shipId, i, l);
    extra.push({ id, description: l.description, suggested_code: l.code, chosen_code: l.code, status: "review", candidates: [], nat_code: l.nat });
    return { ...l, decision: id, open: true };
  });
  if (extra.length > 0) await saveRows(actor, extra, ws);
  return out;
}

const goods = (lines: ShipmentLine[]) => JSON.stringify(lines.map((l) => [l.description, l.code, l.nat]));

/**
 * Registers an invoice, or updates it with its latest codes. Only the person who sent it can send it again, and one who
 * cannot approve codes sends it once: a declarant works on it from then on, and changes are asked for in a message.
 * It belongs to the company of the client staff chose, otherwise to the workspace that is open. True when new.
 */
export async function putShipment(actor: Actor, input: unknown, open: Workspace = ALL): Promise<boolean> {
  if (!can(actor.role, "classify")) throw forbidden();
  const o = (input ?? {}) as Record<string, unknown>;
  if (typeof o.id !== "string" || !ID.test(o.id)) throw bad("id");
  const name = typeof o.name === "string" ? o.name.trim().slice(0, 200) : "";
  if (!name) throw bad("нэр");
  if (!Array.isArray(o.lines) || o.lines.length === 0 || o.lines.length > MAX_LINES) throw bad("мөрүүд");
  const lines = o.lines.map(cleanLine);
  const note = typeof o.note === "string" ? o.note.trim().slice(0, MAX_TEXT) : "";
  const client = await clientFor(actor, o.clientId);
  const ws: Workspace = actor.role === "client" ? await workspaceOf(actor, null) : client?.clientId ? { kind: "client", id: client.clientId } : client ? { kind: "own" } : open;
  const workspace = scope(ws) ?? null;
  const before = await repo().get(o.id);
  if (typeof o.into === "string") {
    // It is a shipment already, or it is another one's: lines must not stand in two places.
    if (before) throw new DecisionError("Энэ нэхэмжлэхийг тусдаа ачаагаар бүртгэсэн байна.", 409);
    return join(actor, o.into, { id: o.id, name }, lines);
  }
  if (before) {
    if (before.company_id !== actor.companyId || before.created_by !== actor.id) throw forbidden();
    if (!can(actor.role, "approve")) {
      // The same goods again: the first answer was lost on the way.
      if (goods(before.lines) === goods(lines)) return false;
      throw new DecisionError("Энэ нэхэмжлэхийг аль хэдийн илгээсэн. Өөрчлөлтөө «Ачаа» хэсгээс мэдүүлэгчид бичнэ үү.", 409);
    }
    await mayWork(actor, before);
    // Lines that came with other invoices stay.
    const later = before.lines.filter((l) => l.invoice);
    if (later.length > 0 && before.lines.length - later.length !== lines.length) throw bad("мөрүүд");
    let k = 0;
    const all = before.lines.map((l) => (l.invoice ? l : lines[k++]));
    if (!(await repo().patchIf(before, { name, lines: later.length > 0 ? all : lines, client_id: client === undefined ? undefined : (client?.id ?? null), workspace_id: client === undefined ? undefined : workspace, updated_at: now() }))) throw busy();
    await stamp(actor.companyId, { ...before, lines: later.length > 0 ? all : lines }, client === undefined ? before.workspace_id : workspace);
    return false;
  }
  const ship: Ship = {
    id: o.id,
    company_id: actor.companyId,
    created_by: actor.id,
    client_id: actor.role === "client" ? actor.id : (client?.id ?? null),
    workspace_id: workspace,
    // A declarant's own invoice is their own work.
    assigned_to: actor.role === "broker" ? actor.id : null,
    name,
    status: "new",
    lines: can(actor.role, "approve") ? lines : await backed(actor, o.id, lines, o.rows, ws),
    due: null,
    // It is being made from one.
    papers: { invoice: "in" },
    created_at: now(),
    updated_at: now(),
  };
  await repo().insert(ship);
  await stamp(actor.companyId, ship, workspace);
  if (note) await write(actor, o.id, { kind: "message", text: note });
  return true;
}

/** The codes of a shipment belong where it does, so its client company's history and memory hold them. */
async function stamp(companyId: string, s: Ship, workspace: string | null): Promise<void> {
  for (const [who, ids] of linesBy(s)) await repo().stamp(companyId, who, workspace, ids);
}

const busy = () => new DecisionError("Энэ ачааг яг одоо өөр хүн өөрчилсөн байна. Дахин оролдоно уу.", 409);

export type QuotedProduct = { description: string; code: string; nat: string | null; /** The AI's answer it was quoted with, for whoever checks the code. */ ai?: Record<string, unknown> };

/**
 * An accepted quote becomes a shipment, with the quote's own id: pressing twice, or again after an error, never makes two.
 * Every code goes to a declarant for checking, whoever does this. Prices stay in the quote.
 */
export async function shipQuote(actor: Actor, quote: { id: string; name: string; products: QuotedProduct[] }, to: { clientId: string; declarant: string | null; due: string | null }): Promise<void> {
  if (!can(actor.role, "assign") || !can(actor.role, "customers")) throw forbidden();
  if (to.due !== null && !isDay(to.due)) throw bad("хугацаа");
  const there = await repo().get(quote.id);
  if (there) {
    if (there.company_id !== actor.companyId) throw forbidden();
    return;
  }
  const client = await clientFor(actor, to.clientId);
  if (!client) throw new DecisionError("Харилцагчаа сонгоно уу.", 422);
  if (to.declarant) await declarantFor(actor, to.declarant);
  const plain = quote.products.map((p) => cleanLine({ description: p.description, code: p.code, nat: p.nat, open: true }));
  const ids = plain.map((l, i) => rowId(quote.id, i, l));
  const rows = plain.map((l, i) => ({
    candidates: [],
    ...quote.products[i].ai,
    id: ids[i],
    description: l.description,
    chosen_code: l.code,
    nat_code: l.nat,
    status: "review",
    suggested_code: quote.products[i].ai?.suggested_code ?? l.code,
  }));
  await saveRows(actor, rows, client.clientId ? { kind: "client", id: client.clientId } : { kind: "own" });
  await repo().insert({
    id: quote.id,
    company_id: actor.companyId,
    created_by: actor.id,
    client_id: client.id,
    workspace_id: client.clientId,
    assigned_to: to.declarant,
    name: quote.name,
    status: "new",
    lines: plain.map((l, i) => ({ ...l, decision: ids[i] })),
    due: to.due,
    papers: {},
    created_at: now(),
    updated_at: now(),
  });
  if (to.declarant) await write(actor, quote.id, { kind: "assigned", text: to.declarant });
}

async function declarantFor(actor: Actor, id: string): Promise<void> {
  const u = (await byId(actor.companyId)).get(id);
  if (!u?.active || !can(u.role, "approve")) throw bad("мэдүүлэгч");
}

/** The client staff chose for an invoice; undefined when nothing was said. */
async function clientFor(actor: Actor, id: unknown): Promise<User | null | undefined> {
  if (id === undefined || !can(actor.role, "track")) return undefined;
  if (id === null || id === "") return null;
  const u = (await byId(actor.companyId)).get(String(id));
  if (!u?.active || u.role !== "client") throw bad("харилцагч");
  return u;
}

/** An invoice joins a shipment: its lines go to the end, or replace the ones it brought before. */
async function join(actor: Actor, id: string, invoice: { id: string; name: string }, lines: ShipmentLine[]): Promise<boolean> {
  // Only those who approve codes: the lines of anyone else need checking first (backed).
  if (!can(actor.role, "approve")) throw forbidden();
  const s = await find(actor, id);
  await mayWork(actor, s);
  if (s.status === "declared" || s.status === "released") throw new DecisionError("Энэ ачааг мэдүүлсэн тул нэхэмжлэх нэмэх боломжгүй.", 409);
  const tagged = lines.map((l): ShipmentLine => ({ ...l, invoice, by: actor.id }));
  const mine = s.lines.filter((l) => l.invoice?.id === invoice.id);
  if (mine.some((l) => l.by !== actor.id)) throw forbidden();
  if (mine.length > 0 && mine.length !== lines.length) throw bad("мөрүүд");
  let k = 0;
  // In place, so a question keeps pointing at its product.
  const all = mine.length > 0 ? s.lines.map((l) => (l.invoice?.id === invoice.id ? tagged[k++] : l)) : [...s.lines, ...tagged];
  if (all.length > MAX_LINES) throw new DecisionError(`Нэг ачаанд ${MAX_LINES} хүртэл бараа багтана.`, 422);
  if (!(await repo().patchIf(s, { lines: all, updated_at: now() }))) throw busy();
  await stamp(actor.companyId, { ...s, lines: tagged }, s.workspace_id);
  await begin(actor, s);
  if (mine.length === 0) await write(actor, id, { kind: "invoice", text: invoice.name });
  return mine.length === 0;
}

/** For the invoice page: the shipments an invoice can join, and the clients it can be for. Staff only. */
/** `into`: a shipment chosen before, offered whatever workspace is open. */
export async function shipmentChoices(actor: Actor, ws: Workspace = ALL, into: string | null = null): Promise<{ ships: { id: string; name: string; client: string | null }[]; clients: { id: string; name: string }[] }> {
  if (!can(actor.role, "track") || !can(actor.role, "approve")) throw forbidden();
  const [ships, people] = await Promise.all([repo().list(actor.companyId), directory(actor.companyId)]);
  const of = scope(ws);
  return {
    ships: ships
      .filter((s) => (of === undefined || s.workspace_id === of || s.id === into) && s.status !== "declared" && s.status !== "released" && worksOn(actor, { assignedTo: s.assigned_to }))
      .map((s) => ({ id: s.id, name: s.name, client: whose(s, people) })),
    clients: [...people.values()].filter((u) => u.role === "client" && u.active && (ws.kind !== "client" || u.clientId === ws.id)).map((u) => ({ id: u.id, name: clientLabel(u.clientName, u.name)! })),
  };
}

/** The saved codes of a shipment, by who sent the line. */
function linesBy(s: Pick<Ship, "lines" | "created_by">): Map<string, string[]> {
  const by = new Map<string, string[]>();
  for (const l of s.lines) if (l.decision) by.set(l.by ?? s.created_by, [...(by.get(l.by ?? s.created_by) ?? []), l.decision]);
  return by;
}

/** The saved codes of some shipments. Only codes whoever sent the line saved, or their company, so a made-up id shows nothing of anyone else's. */
async function codesOf(companyId: string, ships: Ship[]): Promise<Map<string, Code>> {
  const by = new Map<string, { who: string; ws: string | null; ids: Set<string> }>();
  for (const s of ships) for (const [who, ids] of linesBy(s)) {
    const key = `${who} ${s.workspace_id}`;
    const g = by.get(key) ?? { who, ws: s.workspace_id, ids: new Set() };
    for (const id of ids) g.ids.add(id);
    by.set(key, g);
  }
  const found = await Promise.all([...by.values()].map((g) => repo().codes(companyId, g.who, g.ws, [...g.ids])));
  return new Map(found.flat().map((c) => [c.id, c]));
}

const isOpen = (l: ShipmentLine, review: Map<string, Role>) => (l.decision ? review.has(l.decision) : l.open);

/** A line's code as it stands: the saved one, if there is one. */
function codeNow(l: ShipmentLine, codes: Map<string, Code>) {
  const c = l.decision ? codes.get(l.decision) : undefined;
  const hs6 = c?.chosen_code ?? l.code;
  return { code: hs6, nat: natFor(hs6, c ? c.nat_code : l.nat), checking: c ? c.status === "review" : l.open };
}

/** While an answer or a paper is missing the shipment waits for it, and once the last one arrives it no longer does. */
function statusNow(status: ShipmentStatus, needs: number): ShipmentStatus {
  if (needs > 0) return status === "new" || status === "checking" ? "waiting" : status;
  return status === "waiting" ? "checking" : status;
}

const unread = (msgs: Msg[]) => msgs.filter((m) => m.kind === "answer" && !m.done_at);

/** Open questions and missing papers, oldest first. `msgs` of one shipment, newest first. */
function needsOf(s: Ship, msgs: Msg[]): Need[] {
  const told = new Set(unread(msgs).map((m) => m.reply_to));
  return msgs
    .filter((m) => (m.kind === "document" || m.kind === "question") && !m.done_at)
    .reverse()
    .map((m) => ({ id: m.id, kind: m.kind as Need["kind"], text: m.text, about: m.line == null ? null : (s.lines[m.line]?.description ?? null), told: told.has(m.id), at: m.created_at }));
}

/** `msgs` of one shipment, newest first. */
function papersOf(s: Ship, msgs: Msg[]) {
  const told = new Set(unread(msgs).map((m) => m.reply_to));
  return checklist(s.papers, msgs.filter((m) => m.kind === "document").map((m) => ({ id: m.id, text: m.text, done: !!m.done_at, told: told.has(m.id) })));
}

/** By code, its hand-overs, newest first. */
type Events = Map<string, DecisionEvent[]>;

function summarize(s: Ship, msgs: Msg[], review: Map<string, Role>, people: People, events: Events, client: boolean): ShipmentSummary {
  const held = s.lines.flatMap((l) => (l.decision && review.has(l.decision) ? [holderOf(review.get(l.decision)!, events.get(l.decision)?.[0]?.kind)] : []));
  const said = (l: ShipmentLine) => {
    const last = l.decision ? events.get(l.decision)?.[0] : undefined;
    return last?.kind === "return" ? review.has(l.decision!) : last?.kind === "resolve" && !last.seen_at;
  };
  const wrote = msgs.find((m) => m.kind === "message" || m.kind === "question");
  const needs = needsOf(s, msgs);
  const statusAt: ShipmentSummary["statusAt"] = {};
  for (const m of msgs) if (m.kind === "status" && isShipmentStatus(m.text)) statusAt[m.text] ??= m.created_at;
  return {
    id: s.id,
    name: s.name,
    status: statusNow(s.status, needs.length),
    products: s.lines.length,
    checking: s.lines.filter((l) => isOpen(l, review)).length,
    toCheck: held.filter((h) => h === "broker").length,
    withSenior: held.filter((h) => h === "senior").length,
    seniorSaid: s.lines.filter(said).length,
    missing: needs.filter((n) => n.kind === "document").map((n) => n.text),
    needs,
    answers: unread(msgs).length,
    shipAnswers: unread(msgs).filter((a) => msgs.some((m) => m.id === a.reply_to && m.kind === "question" && m.line == null)).length,
    papers: client ? [] : papersOf(s, msgs),
    due: client ? null : s.due,
    clientId: s.client_id,
    clientName: whose(s, people),
    assignedTo: s.assigned_to,
    assignedName: (s.assigned_to && people.get(s.assigned_to)?.name) || null,
    createdBy: s.created_by,
    createdAt: s.created_at,
    updatedAt: s.updated_at,
    statusAt,
    unanswered: wrote && people.get(wrote.user_id)?.role === "client" ? wrote.text : null,
  };
}

const byId = async (companyId: string) => new Map((await listUsers(companyId)).map((u) => [u.id, u]));

/** Everyone in the company, with the names of its client companies. */
type People = Map<string, User> & { firms: Map<string, string> };
async function directory(companyId: string): Promise<People> {
  const [people, clients] = await Promise.all([byId(companyId), listClients(companyId)]);
  return Object.assign(people, { firms: new Map(clients.map((c) => [c.id, c.name])) });
}

/** Whose goods: the client company, and the person there when that is another name. */
const whose = (s: Pick<Ship, "client_id" | "workspace_id">, people: People): string | null =>
  clientLabel(s.workspace_id && people.firms.get(s.workspace_id), s.client_id && people.get(s.client_id)?.name);

/** Staff read the workspace they ask for; a client always only their own. */
export async function listShipments(actor: Actor, ws: Workspace = ALL): Promise<ShipmentSummary[]> {
  const client = actor.role === "client";
  const listed = repo().list(actor.companyId, client ? mineOf(actor) : { workspace: scope(ws) });
  const [ships, msgs, review, people, events] = await Promise.all([
    listed,
    // For a client, other clients' messages are never even read.
    client ? listed.then((l) => repo().messages(actor.companyId, l.map((s) => s.id))) : repo().messages(actor.companyId),
    repo().inReview(actor.companyId),
    directory(actor.companyId),
    client ? [] : listEvents(actor.companyId),
  ]);
  const byCode = Map.groupBy(events, (e) => e.decision_id);
  const of = Map.groupBy(msgs, (m) => m.shipment_id);
  return ships.map((s) => summarize(s, of.get(s.id) ?? [], review, people, byCode, client));
}

export async function getShipment(actor: Actor, id: string): Promise<ShipmentDetail> {
  const s = await find(actor, id);
  const client = actor.role === "client";
  const [msgs, code, people, all, events] = await Promise.all([
    repo().messages(actor.companyId, [id]),
    codesOf(actor.companyId, [s]),
    directory(actor.companyId),
    repo().inReview(actor.companyId),
    client ? [] : listEvents(actor.companyId),
  ]);
  // From the codes themselves: the list of open ones is cut at the newest thousand.
  const review = new Map([...code.values()].filter((c) => c.status === "review").map((c) => [c.id, all.get(c.id) ?? "client"] as const));
  const byCode = Map.groupBy(events, (e) => e.decision_id);
  return {
    ...summarize(s, msgs, review, people, byCode, client),
    items: s.lines.map((l) => ({
      description: l.description,
      ...codeNow(l, code),
      ...(can(actor.role, "review") && l.decision && review.has(l.decision) ? { decision: l.decision } : {}),
      ...(l.invoice ? { invoice: l.invoice.name } : {}),
      ...(!client && l.decision && review.has(l.decision) && holderOf(review.get(l.decision)!, byCode.get(l.decision)?.[0]?.kind) === "senior" ? { senior: true } : {}),
    })),
    activity: client ? [] : activityOf(s, msgs, byCode, people),
    messages: msgs.toReversed().flatMap((m) => (m.kind === "status" || m.kind === "assigned" || m.kind === "invoice" || dropped(s, m) ? [] : [{
      id: m.id,
      kind: m.kind,
      text: m.text,
      by: people.get(m.user_id)?.name ?? "",
      mine: m.user_id === actor.id,
      at: m.created_at,
      done: !!m.done_at,
      line: m.line != null && m.line < s.lines.length ? m.line : null,
      replyTo: m.reply_to,
    }])),
  };
}

/** A request that was closed because the paper is not needed: it was never received, so it is not shown as if it were. */
function dropped(s: Ship, m: Msg): boolean {
  const key = m.kind === "document" && m.done_at ? paperKey(m.text) : null;
  return !!key && (s.papers[key] === "off" || s.papers[key] === "none");
}

const EVENT = { escalate: "Ахлахад шилжүүлсэн", return: "Ахлах буцаасан", resolve: "Ахлах шийдсэн" };

/** What happened to a shipment, newest first. Messages have their own place on the page. */
function activityOf(s: Ship, msgs: Msg[], events: Events, people: Map<string, User>): Activity[] {
  const name = (id: string) => people.get(id)?.name ?? "";
  const out: Activity[] = [];
  for (const m of msgs) {
    const e = { id: m.id, at: m.created_at, by: name(m.user_id), text: m.text };
    if (m.kind === "status") out.push({ ...e, what: "Төлөв", text: isShipmentStatus(m.text) ? SHIPMENT_LABEL[m.text] : m.text });
    if (m.kind === "assigned") out.push({ ...e, what: "Мэдүүлэгч", text: m.text === "-" ? "хуваарилаагүй" : name(m.text) });
    if (m.kind === "invoice") out.push({ ...e, what: "Нэхэмжлэх нэмсэн" });
    if (m.kind === "question") out.push({ ...e, what: "Харилцагчаас асуусан" });
    if (m.kind === "answer") out.push({ ...e, what: "Хариулсан" });
    if (m.kind === "document") {
      out.push({ ...e, what: "Бичиг баримт хүссэн" });
      const key = paperKey(m.text);
      if (m.done_at) out.push({ id: `${m.id}-in`, at: m.done_at, by: "", what: key && s.papers[key] === "off" ? "Бичиг баримт хэрэггүй болсон" : "Бичиг баримт хүлээж авсан", text: m.text });
    }
  }
  for (const l of s.lines) for (const e of (l.decision && events.get(l.decision)) || []) out.push({ id: e.id, at: e.created_at, by: name(e.user_id), what: EVENT[e.kind], text: [l.description, e.reason && ESCALATE_REASON[e.reason], e.text].filter(Boolean).join(": ") });
  // Last, so it stays first in time among what happened in the same moment.
  out.push({ id: s.id, at: s.created_at, by: name(s.created_by), what: "Ачаа бүртгэсэн", text: `${s.lines.filter((l) => !l.invoice).length} бараа` });
  return out.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}

/** One product a client sent, as their history shows it. */
export type ClientProduct = { key: string; description: string; code: string; nat: string | null; checking: boolean; at: string; ship: { id: string; name: string } | null };

/** A client company's products with their final codes, newest first: those of their shipments, then single products they asked about. */
export async function clientProducts(actor: Actor): Promise<ClientProduct[]> {
  const ships = await repo().list(actor.companyId, mineOf(actor));
  const [saved, codes] = await Promise.all([repo().saved(actor.companyId, mineOf(actor)), codesOf(actor.companyId, ships)]);
  const inShips = ships.flatMap((s) =>
    s.lines.map((l, i): ClientProduct => ({ key: `${s.id}-${i}`, description: l.description, ...codeNow(l, codes), at: s.created_at, ship: { id: s.id, name: s.name } })),
  );
  const seen = new Set(inShips.map((p) => memoryKey(p.description)));
  const single = saved.flatMap((d): ClientProduct[] => {
    const key = memoryKey(d.description);
    if (seen.has(key)) return [];
    seen.add(key);
    return [{ key: d.id, description: d.description, code: d.chosen_code, nat: natFor(d.chosen_code, d.nat_code), checking: d.status === "review", at: d.created_at, ship: null }];
  });
  return [...inShips, ...single].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}

/** A change for the action log: the shipment, and what it was before. */
type Was = { name: string; from: string | null };

export async function setStatus(actor: Actor, id: string, status: unknown): Promise<Was> {
  if (!can(actor.role, "track")) throw forbidden();
  if (!isShipmentStatus(status)) throw bad("төлөв");
  const s = await find(actor, id);
  await mayWork(actor, s);
  if (!statusesFor(actor.role, s.status).includes(status)) {
    throw new DecisionError("Гаальд мэдүүлсэн эсэхийг мэдүүлэгч тэмдэглэнэ. Мэдүүлсний дараа та «Гаалиас гарсан» болгож болно.", 403);
  }
  const needs = needsOf(s, await repo().messages(actor.companyId, [id])).length;
  // What is missing would turn it straight back, so say so instead.
  if (statusNow(status, needs) !== status) {
    throw new DecisionError(needs > 0 ? "Харилцагчаас хүссэн мэдээлэл дутуу байна. Хариу, бичиг баримт ирэхэд төлөв өөрөө солигдоно." : "Эхлээд асуулт асууж, эсвэл бичиг баримт хүснэ үү. Төлөв өөрөө солигдоно.", 422);
  }
  await begin(actor, s);
  if (status !== s.status) await write(actor, id, { kind: "status", text: status });
  await repo().patch(id, { status, updated_at: now() });
  return { name: s.name, from: s.status };
}

/** The declarant who works on it. Those who may assign choose anyone; a declarant can take one nobody has. */
export async function assignTo(actor: Actor, id: string, userId: string | null): Promise<Was> {
  const s = await find(actor, id);
  const from = s.assigned_to && ((await byId(actor.companyId)).get(s.assigned_to)?.name ?? null);
  if (actor.role === "broker" && userId === actor.id) {
    await begin(actor, s);
    return { name: s.name, from };
  }
  if (!can(actor.role, "assign")) throw forbidden();
  if (userId) await declarantFor(actor, userId);
  if (userId !== s.assigned_to) await write(actor, id, { kind: "assigned", text: userId ?? "-" });
  await repo().patch(id, { assigned_to: userId, updated_at: now() });
  return { name: s.name, from };
}

/** Everything open in someone's name goes to another declarant, or to nobody, when they can no longer do it. Returns how many. */
export async function handOver(actor: Actor, from: string, to: string | null): Promise<number> {
  if (!can(actor, "users")) throw forbidden();
  if (to) await declarantFor(actor, to);
  const open = (await repo().list(actor.companyId)).filter((s) => s.assigned_to === from && s.status !== "released");
  let n = 0;
  for (const s of open) {
    // Given to someone else in the meantime: it stays with them.
    if (!(await repo().patchIf(s, { assigned_to: to, updated_at: now() }))) {
      if ((await repo().get(s.id))?.assigned_to !== from) continue;
      await repo().patch(s.id, { assigned_to: to, updated_at: now() });
    }
    await write(actor, s.id, { kind: "assigned", text: to ?? "-" });
    n++;
  }
  return n;
}

/** Whose goods these are: that client then sees the shipment. */
export async function setClient(actor: Actor, id: string, userId: string | null): Promise<Was> {
  if (!can(actor.role, "assign")) throw forbidden();
  const s = await find(actor, id);
  const people = await directory(actor.companyId);
  const u = userId ? people.get(userId) : null;
  if (userId && (!u?.active || u.role !== "client")) throw bad("харилцагч");
  // Another client: first their predecessor stops seeing the codes, then the shipment moves.
  const workspace = u?.clientId ?? null;
  await stamp(actor.companyId, s, workspace);
  await repo().patch(id, { client_id: userId, workspace_id: workspace, updated_at: now() });
  return { name: s.name, from: whose(s, people) };
}

/** The day it has to be finished; null takes it off. */
export async function setDue(actor: Actor, id: string, due: string | null): Promise<Was> {
  if (!can(actor.role, "assign")) throw forbidden();
  if (due !== null && !isDay(due)) throw bad("хугацаа");
  const s = await find(actor, id);
  await repo().patch(id, { due, updated_at: now() });
  return { name: s.name, from: s.due };
}

/** Notes about a paper of the list that it is here, that it is not needed, or that neither is so. */
export async function setPaper(actor: Actor, id: string, key: unknown, mark: unknown): Promise<string> {
  if (!can(actor.role, "track")) throw forbidden();
  if (!isPaperKey(key) || (mark !== "in" && mark !== "off" && mark !== "none")) throw bad("бичиг баримт");
  const s = await find(actor, id);
  await mayWork(actor, s);
  if (!(await repo().patchIf(s, { papers: { ...s.papers, [key]: mark }, updated_at: now() }))) throw busy();
  // Nobody waits for it any more.
  const open = (await repo().messages(actor.companyId, [id])).filter((m) => m.kind === "document" && !m.done_at && paperKey(m.text) === key);
  if (mark !== "none") for (const m of open) {
    await repo().setDone(m.id, id, now());
    await repo().readAnswers(id, m.id, now());
  }
  return s.name;
}

/** Asks the client for papers of the list. One that is asked for already is left as it is. */
export async function askPapers(actor: Actor, id: string, keys: unknown): Promise<number> {
  if (!Array.isArray(keys) || keys.length === 0 || !keys.every(isPaperKey)) throw bad("бичиг баримт");
  if (!can(actor.role, "track")) throw forbidden();
  const s = await find(actor, id);
  if (!s.client_id && !s.workspace_id) throw new DecisionError("Энэ ачаанд харилцагч сонгоогүй байна. Эхлээд харилцагчийг нь сонгоно уу.", 422);
  await begin(actor, s);
  let n = 0;
  for (const key of new Set(keys)) if (await request(actor, id, paperLabel(key))) n++;
  await repo().patch(id, { updated_at: now() });
  return n;
}

/** False when the same paper is being waited for already. */
async function request(actor: Actor, id: string, text: string): Promise<boolean> {
  const key = paperKey(text);
  if (key) {
    if ((await repo().messages(actor.companyId, [id])).some((m) => m.kind === "document" && !m.done_at && paperKey(m.text) === key)) return false;
    // Asking for it says more than an earlier «not needed».
    const { papers } = await find(actor, id);
    if (papers[key]) await repo().patch(id, { papers: Object.fromEntries(Object.entries(papers).filter(([k]) => k !== key)), updated_at: now() });
  }
  await write(actor, id, { kind: "document", text });
  return true;
}

/** One row about a shipment. Who may write it is decided by the callers. */
async function write(actor: Actor, id: string, m: Pick<Msg, "kind" | "text"> & Partial<Pick<Msg, "line" | "reply_to" | "done_at">>): Promise<void> {
  const text = m.text.trim();
  if (!text || text.length > MAX_TEXT) throw bad("бичвэр");
  await repo().addMessage({ id: randomUUID(), company_id: actor.companyId, shipment_id: id, user_id: actor.id, line: null, reply_to: null, created_at: now(), done_at: null, ...m, text });
}

/** A message, or a paper asked for. The client and those who work on shipments write; only the latter ask for papers. */
export async function addMessage(actor: Actor, id: string, kind: "message" | "document", text: string): Promise<void> {
  if (!can(actor.role, "track") && (kind === "document" || actor.role !== "client")) throw forbidden();
  const s = await find(actor, id);
  if (kind === "document") {
    await begin(actor, s);
    if (!(await request(actor, id, text))) throw new DecisionError("Энэ бичиг баримтыг аль хэдийн хүссэн байна.", 409);
  } else await write(actor, id, { kind, text });
  await repo().patch(id, { updated_at: now() });
}

async function askOn(actor: Actor, s: Ship, line: number | null, text: string): Promise<void> {
  // Nobody could answer it.
  const client = s.workspace_id ?? s.client_id ?? ((await byId(actor.companyId)).get(s.created_by)?.role === "client" ? s.created_by : null);
  if (!client) throw new DecisionError("Энэ ачаанд харилцагч сонгоогүй байна. Эхлээд харилцагчийг нь сонгоно уу.", 422);
  await begin(actor, s);
  await write(actor, s.id, { kind: "question", text, line });
  await repo().patch(s.id, { updated_at: now() });
}

/** Staff ask the client something: about one product (its place in the lines), or about the whole shipment. */
export async function ask(actor: Actor, id: string, line: number | null, text: string): Promise<void> {
  if (!can(actor.role, "track")) throw forbidden();
  const s = await find(actor, id);
  if (line !== null && !(Number.isInteger(line) && line >= 0 && line < s.lines.length)) throw bad("бараа");
  await askOn(actor, s, line, text);
}

/** Answers a question, or says that a paper was sent. The paper itself stays missing until staff confirm it. */
export async function answer(actor: Actor, id: string, messageId: string, text: string): Promise<void> {
  await mayWork(actor, await find(actor, id));
  const m = (await repo().messages(actor.companyId, [id])).find((x) => x.id === messageId && (x.kind === "question" || x.kind === "document"));
  if (!m) throw new DecisionError("Асуулт олдсонгүй.", 404);
  if (m.done_at) throw new DecisionError(m.kind === "question" ? "Энэ асуулт аль хэдийн хаагдсан." : "Энэ бичиг баримтыг хүлээж авсан.", 409);
  // An answer staff write down themselves, e.g. from a phone call, needs no reading.
  await write(actor, id, { kind: "answer", text, reply_to: m.id, done_at: actor.role === "client" ? null : now() });
  if (m.kind === "question") await repo().setDone(m.id, id, now());
  await repo().patch(id, { updated_at: now() });
}

/**
 * An answer about a product decides its code, so only those who approve codes mark it as dealt with, or whoever asked.
 * Otherwise a coordinator could make it vanish before the declarant saw it.
 */
async function mayClose(actor: Actor, id: string, messageId: string): Promise<void> {
  const m = ID.test(messageId) ? (await repo().messages(actor.companyId, [id])).find((x) => x.id === messageId) : undefined;
  if (!m || (m.kind !== "question" && m.kind !== "document")) throw new DecisionError("Асуулт олдсонгүй.", 404);
  if (m.kind === "question" && m.line != null && m.user_id !== actor.id && !can(actor.role, "approve")) {
    throw new DecisionError("Барааны кодын асуултыг мэдүүлэгч хаана.", 403);
  }
}

/** A paper arrived or a question needs no answer any more; or, with false, the paper did not arrive after all. */
export async function setReceived(actor: Actor, id: string, messageId: string, received: boolean): Promise<void> {
  if (!can(actor.role, "track")) throw forbidden();
  await mayWork(actor, await find(actor, id));
  await mayClose(actor, id, messageId);
  await repo().setDone(messageId, id, received ? now() : null);
  await repo().readAnswers(id, messageId, now());
}

/** Staff have read the answers to a question. */
export async function markRead(actor: Actor, id: string, messageId: string): Promise<void> {
  if (!can(actor.role, "track")) throw forbidden();
  await mayWork(actor, await find(actor, id));
  await mayClose(actor, id, messageId);
  await repo().readAnswers(id, messageId, now());
}

/** What was asked and answered about one saved code, for whoever settles it. */
export type Thread = { shipId: string; shipName: string; clientName: string | null; assignedTo: string | null; assignedName: string | null; /** Someone can answer. */ client: boolean; asked: { id: string; text: string; open: boolean; answers: string[] }[] };

/** The shipment and place of a saved code. */
const placeOf = async (companyId: string, decision: string) => {
  const s = ID.test(decision) ? await repo().byDecision(companyId, decision) : null;
  return s && { s, line: s.lines.findIndex((l) => l.decision === decision) };
};

/** By saved code, for every code that belongs to a shipment. Staff who check codes only. */
export async function threads(actor: Actor): Promise<Record<string, Thread>> {
  if (!can(actor, "queue")) throw forbidden();
  const [ships, msgs, people] = await Promise.all([repo().list(actor.companyId), repo().messages(actor.companyId), directory(actor.companyId)]);
  const of = Map.groupBy(msgs.toReversed(), (m) => m.shipment_id);
  return Object.fromEntries(
    ships.flatMap((s) =>
      s.lines.flatMap((l, i) => {
        if (!l.decision) return [];
        const all = of.get(s.id) ?? [];
        const asked = all
          .filter((m) => m.kind === "question" && m.line === i)
          .map((m) => ({ id: m.id, text: m.text, open: !m.done_at, answers: all.filter((a) => a.reply_to === m.id).map((a) => a.text) }));
        return [[l.decision, { shipId: s.id, shipName: s.name, clientName: whose(s, people), assignedTo: s.assigned_to, assignedName: (s.assigned_to && people.get(s.assigned_to)?.name) || null, client: !!s.client_id || !!s.workspace_id || people.get(s.created_by)?.role === "client", asked }] as const];
      }),
    ),
  );
}

/** Asks the client about the product a saved code belongs to. */
export async function askAbout(actor: Actor, decision: string, text: string): Promise<void> {
  if (!can(actor.role, "track")) throw forbidden();
  const at = await placeOf(actor.companyId, decision);
  if (!at) throw new DecisionError("Энэ бараа ачаанд бүртгэгдээгүй байна.", 404);
  await askOn(actor, at.s, at.line, text);
}

/** Once a code is settled, nothing more is asked about that product. */
export async function closeQuestions(actor: Actor, decision: string): Promise<void> {
  if (!can(actor.role, "review")) throw forbidden();
  const at = await placeOf(actor.companyId, decision);
  if (!at) return;
  const about = (await repo().messages(actor.companyId, [at.s.id])).filter((m) => m.kind === "question" && m.line === at.line);
  for (const m of about) {
    if (!m.done_at) await repo().setDone(m.id, at.s.id, now());
    await repo().readAnswers(at.s.id, m.id, now());
  }
}
