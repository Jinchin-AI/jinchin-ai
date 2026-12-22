// Price quotes of a company. Prices are kept here because a quote is made of them; they never go to the AI or into a shipment.
import { CURRENCIES } from "../fx";
import { addDays } from "../due";
import { feeOf, filled, isQuoteStatus, keyOf, sheetTotals, type QuoteDetail, type QuoteInput, type QuoteStatus, type QuoteSummary, type Sheet, type SheetLine } from "../quote";
import { can } from "../roles";
import { ubDay } from "../when";
import { getCompany, sellerOf } from "./company-store";
import { getDb } from "./db";
import { ALL, DecisionError, scope, type Actor, type Workspace } from "./decisions-store";
import { natFor } from "./nat-codes";
import { assertStorage, q, remote, rest } from "./rest";
import { shipQuote } from "./shipments-store";
import { clientLabel, listUsers, type User } from "./users";

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_LINES = 100;
const MAX_INPUT = 700_000;
const MAX_LIST = 500;

type Row = {
  id: string;
  company_id: string;
  created_by: string;
  client_id: string | null;
  client_name: string;
  number: string;
  status: QuoteStatus;
  days: number;
  issued_on: string | null;
  valid_until: string | null;
  total: number;
  products: number;
  input: QuoteInput;
  sheet: Sheet;
  shipment_id: string | null;
  created_at: string;
  updated_at: string;
};
type Head = Omit<Row, "input" | "sheet">;
type Patch = Partial<Omit<Row, "id" | "company_id" | "created_by" | "number" | "created_at">>;

type Repo = {
  list(companyId: string): Promise<Head[]>;
  get(id: string): Promise<Row | null>;
  insert(r: Row): Promise<void>;
  /** Only while the row is as it was read; false when someone changed it meanwhile. */
  patchIf(r: Pick<Row, "id" | "updated_at">, p: Patch): Promise<boolean>;
  remove(r: Pick<Row, "id" | "updated_at">): Promise<boolean>;
};

const HEAD = "id,company_id,created_by,client_id,client_name,number,status,days,issued_on,valid_until,total,products,shipment_id,created_at,updated_at";

const sqlite: Repo = {
  async list(companyId) {
    return getDb().prepare(`SELECT ${HEAD} FROM quotes WHERE company_id = ? ORDER BY updated_at DESC LIMIT ${MAX_LIST}`).all(companyId) as unknown as Head[];
  },
  async get(id) {
    const r = getDb().prepare("SELECT * FROM quotes WHERE id = ?").get(id);
    return r ? ({ ...r, input: JSON.parse(String(r.input)), sheet: JSON.parse(String(r.sheet)) } as unknown as Row) : null;
  },
  async insert(r) {
    // Column names come from the Row built below, never from a request.
    const cols = Object.entries(r);
    getDb()
      .prepare(`INSERT INTO quotes (${cols.map(([k]) => k).join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`)
      .run(...cols.map(([, v]) => (v !== null && typeof v === "object" ? JSON.stringify(v) : v)));
  },
  async patchIf(r, p) {
    const cols = Object.entries(p).filter(([, v]) => v !== undefined);
    const out = getDb()
      .prepare(`UPDATE quotes SET ${cols.map(([k]) => `${k} = ?`).join(", ")} WHERE id = ? AND updated_at = ?`)
      .run(...cols.map(([, v]) => (v !== null && typeof v === "object" ? JSON.stringify(v) : v)), r.id, r.updated_at);
    return Number(out.changes) > 0;
  },
  async remove(r) {
    return Number(getDb().prepare("DELETE FROM quotes WHERE id = ? AND updated_at = ? AND status = 'draft'").run(r.id, r.updated_at).changes) > 0;
  },
};

const supabase: Repo = {
  async list(companyId) {
    return rest<Head[]>(`app_quotes?company_id=eq.${q(companyId)}&select=${HEAD}&order=updated_at.desc&limit=${MAX_LIST}`);
  },
  async get(id) {
    const [r] = await rest<Row[]>(`app_quotes?id=eq.${q(id)}&select=*`);
    return r ?? null;
  },
  async insert(r) {
    await rest("app_quotes", { method: "POST", body: r, prefer: "return=minimal" });
  },
  async patchIf(r, p) {
    return (await rest<unknown[]>(`app_quotes?id=eq.${q(r.id)}&updated_at=eq.${q(r.updated_at)}&select=id`, { method: "PATCH", body: p, prefer: "return=representation" })).length > 0;
  },
  async remove(r) {
    return (await rest<unknown[]>(`app_quotes?id=eq.${q(r.id)}&updated_at=eq.${q(r.updated_at)}&status=eq.draft&select=id`, { method: "DELETE", prefer: "return=representation" })).length > 0;
  },
};

function repo(): Repo {
  assertStorage();
  return remote() ? supabase : sqlite;
}

const bad = (what: string) => new DecisionError(`Буруу мэдээлэл: ${what}`, 422);
const forbidden = () => new DecisionError("Энэ үйлдлийг хийх эрхгүй байна.", 403);
const busy = () => new DecisionError("Энэ саналыг өөр хүн өөрчилсөн байна. Хуудсаа шинэчилнэ үү.", 409);

/** Everyone who quotes reads the company's quotes; one's own, or as a coordinator or the admin anyone's, can be changed. */
export const mayChange = (actor: Pick<Actor, "id" | "role">, x: { createdBy: string }) => can(actor.role, "customers") || (can(actor.role, "quote") && x.createdBy === actor.id);

const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const money = (v: unknown): number | null => {
  if (v == null) return null;
  if (typeof v !== "number" || !Number.isFinite(v) || v < 0 || v > 1e15) throw bad("дүн");
  return v;
};

function cleanInput(v: unknown): QuoteInput {
  const o = (v ?? {}) as Record<string, unknown>;
  if (JSON.stringify(o).length > MAX_INPUT) throw new DecisionError("Үнийн санал хэт том байна. Барааг хэд хэдэн саналд хуваана уу.", 422);
  if (!Array.isArray(o.lines) || o.lines.length > MAX_LINES) throw bad("бараа");
  const lines = o.lines.map((l, i) => {
    const x = (l ?? {}) as Record<string, unknown>;
    return { id: i + 1, name: text(x.name, 500), qty: text(x.qty, 30), price: text(x.price, 30), origin: text(x.origin, 2) };
  });
  const names = new Set(filled(lines).map((l) => keyOf(l.name)));
  const results: QuoteInput["results"] = {};
  const picks: QuoteInput["picks"] = {};
  for (const [k, r] of Object.entries((o.results ?? {}) as Record<string, unknown>)) {
    const x = r as { code?: unknown; description?: unknown; candidates?: unknown } | null;
    if (!names.has(k)) continue;
    if (!x || typeof x.code !== "string" || !/^\d{6}$/.test(x.code) || typeof x.description !== "string" || !Array.isArray(x.candidates)) throw bad("код");
    results[k] = r as QuoteInput["results"][string];
  }
  for (const [k, nat] of Object.entries((o.picks ?? {}) as Record<string, unknown>)) if (names.has(k) && typeof nat === "string" && /^\d{8}$/.test(nat)) picks[k] = nat;
  if (typeof o.currency !== "string" || !CURRENCIES.includes(o.currency)) throw bad("валют");
  return { lines, currency: o.currency, freight: text(o.freight, 30), fee: text(o.fee, 30), certificate: o.certificate === true, results, picks };
}

function cleanSheet(v: unknown, input: QuoteInput): Sheet {
  const o = (v ?? {}) as Record<string, unknown>;
  if (!Array.isArray(o.lines) || o.lines.length > MAX_LINES) throw bad("бараа");
  const lines = o.lines.map((l): SheetLine => {
    const x = (l ?? {}) as Record<string, unknown>;
    const name = text(x.name, 500);
    if (!name || typeof x.code !== "string" || !/^\d{6}$/.test(x.code)) throw bad("бараа");
    const [value, duty, vat, other, total] = [x.value, x.duty, x.vat, x.other, x.total].map(money);
    return {
      name,
      qty: text(x.qty, 30),
      unit: text(x.unit, 10) || null,
      price: text(x.price, 30),
      code: x.code,
      nat: natFor(x.code, typeof x.nat === "string" ? x.nat : null),
      check: x.check !== false,
      flags: (Array.isArray(x.flags) ? x.flags : []).filter((f) => typeof f === "string").slice(0, 10) as SheetLine["flags"],
      value,
      duty,
      vat,
      other,
      total,
      gap: total == null ? text(x.gap, 100) || "Тооцоо дутуу" : null,
    };
  });
  return { lines, currency: input.currency, fee: feeOf(input.fee), saves: money(o.saves) ?? 0, fxDate: text(o.fxDate, 10) };
}

const now = () => new Date().toISOString();

const people = async (companyId: string) => new Map((await listUsers(companyId)).map((u) => [u.id, u]));

const labelOf = (u: User | undefined) => (u ? clientLabel(u.clientName, u.name) : null);

function toSummary(r: Head, names: Awaited<ReturnType<typeof people>>): QuoteSummary {
  return {
    id: r.id,
    number: r.number,
    status: r.status,
    clientId: r.client_id,
    clientName: (r.client_id && labelOf(names.get(r.client_id))) || r.client_name,
    createdBy: r.created_by,
    createdByName: names.get(r.created_by)?.name ?? "",
    total: Number(r.total),
    products: Number(r.products),
    days: Number(r.days),
    issuedOn: r.issued_on,
    validUntil: r.valid_until,
    shipmentId: r.shipment_id,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

/** `ws`: only quotes for one client company, or, for the brokerage's own work, for nobody registered. */
export async function listQuotes(actor: Actor, ws: Workspace = ALL): Promise<QuoteSummary[]> {
  if (!can(actor.role, "quote")) throw forbidden();
  const [rows, names] = await Promise.all([repo().list(actor.companyId), people(actor.companyId)]);
  const of = scope(ws);
  return rows.filter((r) => of === undefined || ((r.client_id && names.get(r.client_id)?.clientId) || null) === of).map((r) => toSummary(r, names));
}

async function find(actor: Actor, id: string): Promise<Row> {
  if (!can(actor.role, "quote")) throw forbidden();
  const r = ID.test(id) ? await repo().get(id) : null;
  if (!r || r.company_id !== actor.companyId) throw new DecisionError("Үнийн санал олдсонгүй.", 404);
  return r;
}

export async function getQuote(actor: Actor, id: string): Promise<QuoteDetail> {
  const r = await find(actor, id);
  const s = toSummary(r, await people(actor.companyId));
  // What was sent keeps the name it was sent with.
  return { ...s, clientName: r.status === "draft" ? s.clientName : r.client_name, input: r.input, sheet: r.sheet };
}

/** The registered customers a quote can be for. */
export async function quoteClients(actor: Actor, ws: Workspace = ALL): Promise<{ id: string; name: string }[]> {
  if (!can(actor.role, "quote")) throw forbidden();
  return [...(await people(actor.companyId)).values()].filter((u) => u.role === "client" && u.active && (ws.kind !== "client" || u.clientId === ws.id)).map((u) => ({ id: u.id, name: labelOf(u)! }));
}

async function clientOf(actor: Actor, id: unknown): Promise<{ id: string; name: string } | null> {
  if (id == null || id === "") return null;
  const u = (await people(actor.companyId)).get(String(id));
  if (!u?.active || u.role !== "client") throw bad("харилцагч");
  return { id: u.id, name: labelOf(u)! };
}

/** Saves a draft; `version` is the `updatedAt` it was opened with, null for a new one. Returns the new version. */
export async function saveQuote(actor: Actor, v: unknown): Promise<{ id: string; number: string; version: string; created: boolean }> {
  if (!can(actor.role, "quote")) throw forbidden();
  const o = (v ?? {}) as Record<string, unknown>;
  if (typeof o.id !== "string" || !ID.test(o.id)) throw bad("id");
  if (typeof o.number !== "string" || !/^ҮС-\d{8}-[A-Z2-9]{4}$/.test(o.number)) throw bad("дугаар");
  const days = Number(o.days);
  if (!Number.isInteger(days) || days < 1 || days > 90) throw bad("хугацаа");
  const input = cleanInput(o.input);
  if (filled(input.lines).length === 0) throw new DecisionError("Дор хаяж нэг бараа бичнэ үү.", 422);
  const sheet = cleanSheet(o.sheet, input);
  const client = await clientOf(actor, o.clientId);
  const fields = { client_id: client?.id ?? null, client_name: client?.name ?? text(o.clientName, 200), days, total: Math.round(sheetTotals(sheet).grand), products: filled(input.lines).length, input, sheet };
  const at = now();
  const before = await repo().get(o.id);
  if (!before) {
    await repo().insert({ id: o.id, company_id: actor.companyId, created_by: actor.id, number: o.number, status: "draft", issued_on: null, valid_until: null, shipment_id: null, created_at: at, updated_at: at, ...fields });
    return { id: o.id, number: o.number, version: at, created: true };
  }
  if (before.company_id !== actor.companyId || !mayChange(actor, { createdBy: before.created_by })) throw forbidden();
  if (before.status !== "draft") throw new DecisionError("Илгээсэн саналыг өөрчлөхгүй. Хуулбарлаж шинэ санал гаргана уу.", 409);
  if (Date.parse(before.updated_at) !== Date.parse(String(o.version)) || !(await repo().patchIf(before, { ...fields, updated_at: at }))) throw busy();
  return { id: o.id, number: before.number, version: at, created: false };
}

/** sent: the figures are fixed from here on. accepted, declined: what the client said; sent again takes that back. */
export async function setQuoteStatus(actor: Actor, id: string, status: unknown): Promise<{ number: string; from: QuoteStatus }> {
  if (!isQuoteStatus(status) || status === "draft") throw bad("төлөв");
  const r = await find(actor, id);
  if (!mayChange(actor, { createdBy: r.created_by })) throw forbidden();
  if (r.status === status) return { number: r.number, from: r.status };
  if (r.shipment_id) throw new DecisionError("Энэ саналаас ачаа үүсгэсэн тул төлөвийг өөрчлөхгүй.", 409);
  if (r.status !== "draft") {
    if (!(await repo().patchIf(r, { status, updated_at: now() }))) throw busy();
    return { number: r.number, from: r.status };
  }
  if (status !== "sent") throw new DecisionError("Эхлээд саналаа илгээсэн гэж тэмдэглэнэ үү.", 422);
  const client = await clientOf(actor, r.client_id);
  const name = client?.name ?? r.client_name;
  if (!name) throw new DecisionError("Харилцагчаа сонгох, эсвэл нэрийг нь бичнэ үү.", 422);
  const { missing } = sheetTotals(r.sheet);
  if (missing > 0 || r.sheet.lines.length !== filled(r.input.lines).length) throw new DecisionError("Зарим барааны татвар тооцогдоогүй байна. Код, тоо, үнийг гүйцээнэ үү.", 422);
  const day = ubDay(Date.now());
  if (!(await repo().patchIf(r, { status, sheet: { ...r.sheet, seller: sellerOf(await getCompany(actor.companyId)) }, client_name: name, issued_on: day, valid_until: addDays(day, r.days), updated_at: now() }))) throw busy();
  return { number: r.number, from: r.status };
}

export async function removeDraft(actor: Actor, id: string): Promise<string> {
  const r = await find(actor, id);
  if (!mayChange(actor, { createdBy: r.created_by })) throw forbidden();
  if (r.status !== "draft") throw new DecisionError("Зөвхөн ноорог устгана.", 409);
  if (!(await repo().remove(r))) throw busy();
  return r.number;
}

/** An accepted quote becomes a shipment. Returns its id: again the same one when it was made before. */
export async function convertQuote(actor: Actor, id: string, to: { clientId?: unknown; declarant?: unknown; due?: unknown }): Promise<{ shipment: string; number: string; client: string }> {
  if (!can(actor.role, "customers") || !can(actor.role, "assign")) throw forbidden();
  const r = await find(actor, id);
  if (r.status !== "accepted") throw new DecisionError("Харилцагч зөвшөөрсний дараа ачаа үүсгэнэ.", 409);
  const client = r.shipment_id ? null : await clientOf(actor, r.client_id ?? to.clientId);
  if (!r.shipment_id) {
    if (!client) throw new DecisionError("Бүртгэлтэй харилцагч сонгоно уу.", 422);
    await shipQuote(
      actor,
      {
        id: r.id,
        name: `${r.number} · ${client.name}`.slice(0, 200),
        products: r.sheet.lines.map((l) => {
          const a = r.input.results[keyOf(l.name)];
          return { description: l.name, code: l.code, nat: l.nat, ai: a && { suggested_code: a.code, candidates: a.candidates, confidence: a.confidence, reason: a.reason, model: a.model ?? null, prompt_version: a.prompt_version ?? null, tariff_edition: a.tariff_edition ?? null } };
        }),
      },
      { clientId: client.id, declarant: to.declarant ? String(to.declarant) : null, due: to.due ? String(to.due) : null },
    );
    if (!(await repo().patchIf(r, { shipment_id: r.id, client_id: client.id, updated_at: now() }))) throw busy();
  }
  return { shipment: r.shipment_id ?? r.id, number: r.number, client: client?.name ?? r.client_name };
}

/** The quote a shipment was made from; null when there is none or this person does not see quotes. */
export async function quoteOf(actor: Actor, shipment: string): Promise<{ id: string; number: string } | null> {
  if (!can(actor.role, "quote")) return null;
  const r = await repo().get(shipment);
  return r && r.company_id === actor.companyId && r.shipment_id === shipment ? { id: r.id, number: r.number } : null;
}
