// A company's approved and sent-for-checking codes. Every call is scoped to the actor's company and role.
// The rules live here once; the rows live in Supabase on the live site, or in the local SQLite file.
import { randomUUID } from "node:crypto";
import { can, holderOf, isRole, type EventKind, type Role } from "../roles";
import type { Decision, DecisionStatus } from "../decisions";
import type { Fact } from "../stats";
import { CHANGE_REASON, ESCALATE_REASON, isChangeReason, isCorrection, isEscalateReason, isMissingFact, type ChangeReason, type EscalateReason, type MissingFact } from "../review-reasons";
import { natFor, natsOf } from "./nat-codes";
import { getDb } from "./db";
import { assertStorage, q, remote, rest } from "./rest";
import { listClients } from "./users";

export type Actor = { id: string; companyId: string; role: Role; /** Also runs the company; see roles.ts. */ admin?: boolean; /** A client user's company. */ clientId?: string | null };

/**
 * Whose work a list shows or a save belongs to. Staff choose it (the workspace switcher, cookie
 * jinchin_ws): every client, the brokerage's own work, or one client company. A client user always works in
 * their company's workspace.
 */
export type Workspace = { kind: "all" } | { kind: "own" } | { kind: "client"; id: string };
export const ALL: Workspace = { kind: "all" };

/** The workspace a request asks for, checked: a client company must be one of this brokerage's. */
export async function workspaceOf(actor: Actor, asked: string | null | undefined): Promise<Workspace> {
  if (actor.role === "client") return actor.clientId ? { kind: "client", id: actor.clientId } : { kind: "own" };
  if (asked === "own") return { kind: "own" };
  if (asked && ID.test(asked) && (await listClients(actor.companyId)).some((c) => c.id === asked)) return { kind: "client", id: asked };
  return ALL;
}

/** What a workspace holds: a client company's, the brokerage's own (null), or everything (undefined). */
export const scope = (ws: Workspace): string | null | undefined => (ws.kind === "client" ? ws.id : ws.kind === "own" ? null : undefined);

export class DecisionError extends Error {
  status: 403 | 404 | 409 | 422;

  // Plain field, not constructor shorthand, so Node can run this file in npm test.
  constructor(message: string, status: 403 | 404 | 409 | 422) {
    super(message);
    this.status = status;
  }
}

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HS6 = /^\d{6}$/;
const NAT = /^\d{8}$/;
const MAX_ROWS = 500;

const str = (v: unknown, max: number): string | null => (typeof v === "string" && v.length <= max ? v : null);
const optStr = (v: unknown, max: number) => (v == null ? null : str(v, max));

type Clean = Omit<Decision, "created_at" | "changed" | "resolved_at" | "user_id" | "resolved_by">;

/** One row from the browser, checked field by field. Throws on anything unexpected. */
function clean(r: unknown, role: Role): Clean {
  const bad = (what: string) => new DecisionError(`Буруу мэдээлэл: ${what}`, 422);
  if (typeof r !== "object" || r === null) throw bad("мөр");
  const o = r as Record<string, unknown>;
  const id = str(o.id, 36);
  if (!id || !ID.test(id)) throw bad("id");
  const description = str(o.description, 2000)?.trim();
  if (!description) throw bad("барааны нэр");
  const suggested = str(o.suggested_code, 6);
  const chosen = str(o.chosen_code, 6);
  if (!suggested || !HS6.test(suggested) || !chosen || !HS6.test(chosen)) throw bad("код");
  if (o.status !== "accepted" && o.status !== "review") throw bad("төлөв");
  const nat = optStr(o.nat_code, 8);
  if (nat !== null && !NAT.test(nat)) throw bad("8 оронтой код");
  if (!Array.isArray(o.candidates) || o.candidates.length > 30) throw bad("сонголтууд");
  const candidates = JSON.stringify(o.candidates);
  if (candidates.length > 60_000) throw bad("сонголтууд");
  const confidence = o.confidence == null ? null : Number(o.confidence);
  if (confidence !== null && !(confidence >= 0 && confidence <= 1)) throw bad("магадлал");
  return {
    id,
    description,
    suggested_code: suggested,
    chosen_code: chosen,
    // Only those who may approve can save a code as approved; everyone else's goes for checking.
    status: can(role, "approve") ? o.status : "review",
    candidates: JSON.parse(candidates),
    note: optStr(o.note, 1000),
    // One that is not under these 6 digits is not kept; the only one there is needs no choosing.
    nat_code: natFor(chosen, nat),
    model: optStr(o.model, 100),
    prompt_version: optStr(o.prompt_version, 100),
    tariff_edition: optStr(o.tariff_edition, 100),
    confidence,
    reason: optStr(o.reason, 4000),
  };
}

/** A client user's: their company's, and what they sent themselves before they had one. */
export type Mine = { userId: string; clientId: string | null };
/** clientId: undefined for every workspace, null for the brokerage's own work, an id for one client company. */
type Filter = { companyId: string; mine?: Mine; clientId?: string | null; status?: DecisionStatus; senders?: Role[]; limit: number };
/** A hand-over: `escalate` goes to a senior; `return` and `resolve` are the senior's answers. */
export type DecisionEvent = { id: string; company_id: string; decision_id: string; user_id: string; kind: EventKind; text: string; created_at: string; seen_at: string | null; /** escalate: why. */ reason: EscalateReason | null; /** escalate, return: what is not known about the product. */ missing: MissingFact[] };
type Memory = { description: string; chosen_code: string };

type Head = { submitted_role: unknown; chosen_code: string; nat_code: string | null; user_id: string; status: string; description: string };
/** What was sent and why it was wrong. */
type Correction = { from: string; why: ChangeReason };

/** Where the rows are kept. */
type Repo = {
  /** Inserts the rows that are not stored yet, all or none; returns how many were new. */
  insert(actor: Actor, clientId: string | null, rows: Clean[]): Promise<number>;
  list(f: Filter): Promise<Decision[]>;
  memory(f: Filter): Promise<Memory[]>;
  /** Rows since a moment, newest first, without the bulky candidates. */
  facts(f: Filter, since: string): Promise<Fact[]>;
  head(id: string, companyId: string): Promise<Head | null>;
  /** Newest first: the company's recent ones, or one code's. */
  events(companyId: string, decision?: string): Promise<DecisionEvent[]>;
  addEvent(e: DecisionEvent): Promise<void>;
  seeEvents(companyId: string, decision: string, at: string): Promise<void>;
  /** Settles a row still in review; null when it is not (any more). */
  resolve(actor: Actor, id: string, chosen: string, nat: string | null, note: string | null, fix: Correction | null): Promise<Decision | null>;
};

function toDecision(r: Record<string, unknown>): Decision {
  const role = isRole(r.submitted_role) ? r.submitted_role : "broker";
  const name = (v: unknown) => (v && typeof v === "object" ? (v as { name?: string }).name : v);
  const by = name(r.created_by_name ?? r.creator);
  const resolver = name(r.resolved_by_name ?? r.resolver);
  const client = name(r.client_name ?? r.client);
  return {
    id: String(r.id),
    created_at: String(r.created_at),
    description: String(r.description),
    suggested_code: String(r.suggested_code),
    chosen_code: String(r.chosen_code),
    changed: r.suggested_code !== r.chosen_code,
    status: r.status as DecisionStatus,
    candidates: listIn(r.candidates) as Decision["candidates"],
    note: r.note == null ? null : String(r.note),
    resolved_at: r.resolved_at == null ? null : String(r.resolved_at),
    user_id: String(r.user_id),
    resolved_by: r.resolved_by == null ? null : String(r.resolved_by),
    nat_code: r.nat_code == null ? null : String(r.nat_code),
    model: r.model == null ? null : String(r.model),
    prompt_version: r.prompt_version == null ? null : String(r.prompt_version),
    tariff_edition: r.tariff_edition == null ? null : String(r.tariff_edition),
    confidence: r.confidence == null ? null : Number(r.confidence),
    reason: r.reason == null ? null : String(r.reason),
    created_by_name: String(by ?? ""),
    resolved_by_name: resolver == null ? null : String(resolver),
    submitted_role: role,
    client_id: r.client_id == null ? null : String(r.client_id),
    client_name: client == null ? null : String(client),
    changed_from: r.changed_from == null ? null : String(r.changed_from),
    change_reason: isChangeReason(r.change_reason) ? r.change_reason : null,
  };
}

/** A stored list. One row that cannot be read is shown without it; it must not take the whole page down. */
function listIn(v: unknown): unknown[] {
  try {
    const l = typeof v === "string" ? JSON.parse(v) : v;
    return Array.isArray(l) ? l : [];
  } catch {
    return [];
  }
}

function toEvent(r: Record<string, unknown>): DecisionEvent {
  return { ...(r as unknown as DecisionEvent), reason: isEscalateReason(r.reason) ? r.reason : null, missing: listIn(r.missing).filter(isMissingFact) };
}

const FACT = "id,created_at,description,suggested_code,chosen_code,status,confidence,submitted_role,user_id,resolved_by,resolved_at,changed_from,change_reason";

const SQL = `SELECT d.*, u.name AS created_by_name, r.name AS resolved_by_name, cl.name AS client_name
  FROM decisions d JOIN users u ON u.id = d.user_id LEFT JOIN users r ON r.id = d.resolved_by LEFT JOIN clients cl ON cl.id = d.client_id`;

/** SQL conditions for a filter, shared by the list, the memory and the figures. */
function sqlWhere(f: Filter): { where: string; args: (string | number)[] } {
  const where = ["d.company_id = ?"];
  const args: (string | number)[] = [f.companyId];
  if (f.mine?.clientId) {
    where.push("(d.client_id = ? OR (d.client_id IS NULL AND d.user_id = ?))");
    args.push(f.mine.clientId, f.mine.userId);
  } else if (f.mine) {
    where.push("d.user_id = ?");
    args.push(f.mine.userId);
  }
  if (f.clientId === null) where.push("d.client_id IS NULL");
  else if (f.clientId) {
    where.push("d.client_id = ?");
    args.push(f.clientId);
  }
  if (f.status) {
    where.push("d.status = ?");
    args.push(f.status);
  }
  if (f.senders) {
    where.push(`d.submitted_role IN (${f.senders.map(() => "?").join(",")})`);
    args.push(...f.senders);
  }
  return { where: where.join(" AND "), args };
}

const sqlite: Repo = {
  async insert(actor, clientId, list) {
    const db = getDb();
    const insert = db.prepare(
      `INSERT OR IGNORE INTO decisions (id, company_id, user_id, submitted_role, created_at, description, suggested_code,
         chosen_code, status, candidates, note, nat_code, model, prompt_version, tariff_edition, confidence, reason, client_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const now = new Date().toISOString();
    let saved = 0;
    db.exec("BEGIN");
    try {
      for (const d of list) {
        const r = insert.run(d.id, actor.companyId, actor.id, actor.role, now, d.description, d.suggested_code, d.chosen_code,
          d.status, JSON.stringify(d.candidates), d.note ?? null, d.nat_code ?? null, d.model ?? null, d.prompt_version ?? null,
          d.tariff_edition ?? null, d.confidence ?? null, d.reason ?? null, clientId);
        saved += Number(r.changes);
      }
      db.exec("COMMIT");
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
    return saved;
  },
  async list(f) {
    const { where, args } = sqlWhere(f);
    return getDb()
      .prepare(`${SQL} WHERE ${where} ORDER BY d.created_at DESC, d.rowid DESC LIMIT ?`)
      .all(...args, f.limit)
      .map(toDecision);
  },
  async memory(f) {
    const { where, args } = sqlWhere(f);
    return getDb()
      .prepare(
        `SELECT d.description, d.chosen_code FROM decisions d WHERE ${where} AND d.status IN ('accepted','resolved')
         ORDER BY d.created_at DESC, d.rowid DESC LIMIT ?`,
      )
      .all(...args, f.limit)
      .map((r) => ({ description: String(r.description), chosen_code: String(r.chosen_code) }));
  },
  async facts(f, since) {
    const { where, args } = sqlWhere(f);
    return getDb()
      .prepare(`SELECT ${FACT} FROM decisions d WHERE ${where} AND d.created_at >= ? ORDER BY d.created_at DESC, d.rowid DESC LIMIT ?`)
      .all(...args, since, f.limit) as unknown as Fact[];
  },
  async head(id, companyId) {
    const r = getDb().prepare("SELECT submitted_role, chosen_code, nat_code, user_id, status, description FROM decisions WHERE id = ? AND company_id = ?").get(id, companyId);
    return (r as unknown as Head) ?? null;
  },
  async events(companyId, decision) {
    return getDb()
      .prepare(`SELECT * FROM decision_events WHERE company_id = ? ${decision ? "AND decision_id = ?" : ""} ORDER BY created_at DESC, rowid DESC LIMIT 1000`)
      .all(...(decision ? [companyId, decision] : [companyId])).map(toEvent);
  },
  async addEvent(e) {
    getDb()
      .prepare("INSERT INTO decision_events (id, company_id, decision_id, user_id, kind, text, created_at, seen_at, reason, missing) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .run(e.id, e.company_id, e.decision_id, e.user_id, e.kind, e.text, e.created_at, e.seen_at, e.reason, JSON.stringify(e.missing));
  },
  async seeEvents(companyId, decision, at) {
    getDb().prepare("UPDATE decision_events SET seen_at = ? WHERE company_id = ? AND decision_id = ? AND seen_at IS NULL").run(at, companyId, decision);
  },
  async resolve(actor, id, chosen, nat, note, fix) {
    const r = getDb()
      .prepare(
        "UPDATE decisions SET status = 'resolved', chosen_code = ?, nat_code = ?, note = ?, resolved_at = ?, resolved_by = ?, changed_from = ?, change_reason = ? WHERE id = ? AND company_id = ? AND status = 'review'",
      )
      .run(chosen, nat, note, new Date().toISOString(), actor.id, fix?.from ?? null, fix?.why ?? null, id, actor.companyId);
    if (Number(r.changes) === 0) return null;
    return toDecision(getDb().prepare(`${SQL} WHERE d.id = ?`).get(id)!);
  },
};

const NAMES = "creator:app_users!app_decisions_user_fk(name),resolver:app_users!app_decisions_resolver_fk(name),client:app_clients(name)";

/** PostgREST filters for a filter, shared by the list, the memory and the figures. */
function restWhere(f: Filter): string {
  const parts = [`company_id=eq.${q(f.companyId)}`];
  if (f.mine?.clientId) parts.push(`or=(client_id.eq.${q(f.mine.clientId)},and(client_id.is.null,user_id.eq.${q(f.mine.userId)}))`);
  else if (f.mine) parts.push(`user_id=eq.${q(f.mine.userId)}`);
  if (f.clientId === null) parts.push("client_id=is.null");
  else if (f.clientId) parts.push(`client_id=eq.${q(f.clientId)}`);
  if (f.status) parts.push(`status=eq.${q(f.status)}`);
  if (f.senders) parts.push(`submitted_role=in.(${f.senders.join(",")})`);
  return parts.join("&");
}

const supabase: Repo = {
  async insert(actor, clientId, list) {
    // One statement: a bad row fails them all; ids already stored are skipped and not returned.
    const rows = list.map((d) => ({
      id: d.id,
      company_id: actor.companyId,
      user_id: actor.id,
      submitted_role: actor.role,
      description: d.description,
      suggested_code: d.suggested_code,
      chosen_code: d.chosen_code,
      status: d.status,
      candidates: d.candidates,
      note: d.note ?? null,
      nat_code: d.nat_code ?? null,
      model: d.model ?? null,
      prompt_version: d.prompt_version ?? null,
      tariff_edition: d.tariff_edition ?? null,
      confidence: d.confidence ?? null,
      reason: d.reason ?? null,
      client_id: clientId,
    }));
    const saved = await rest<unknown[]>("app_decisions?on_conflict=id&select=id", {
      method: "POST",
      body: rows,
      prefer: "resolution=ignore-duplicates,return=representation",
    });
    return saved.length;
  },
  async list(f) {
    const rows = await rest<Record<string, unknown>[]>(`app_decisions?${restWhere(f)}&select=*,${NAMES}&order=created_at.desc,seq.desc&limit=${f.limit}`);
    return rows.map(toDecision);
  },
  async memory(f) {
    return rest<Memory[]>(
      `app_decisions?${restWhere(f)}&status=in.(accepted,resolved)&select=description,chosen_code&order=created_at.desc,seq.desc&limit=${f.limit}`,
    );
  },
  async facts(f, since) {
    // PostgREST answers at most 1,000 rows at a time.
    const out: Fact[] = [];
    while (out.length < f.limit) {
      const page = await rest<Fact[]>(
        `app_decisions?${restWhere(f)}&created_at=gte.${q(since)}&select=${FACT}&order=created_at.desc,seq.desc&limit=1000&offset=${out.length}`,
      );
      out.push(...page);
      if (page.length < 1000) break;
    }
    return out;
  },
  async head(id, companyId) {
    const [r] = await rest<Head[]>(`app_decisions?id=eq.${q(id)}&company_id=eq.${q(companyId)}&select=submitted_role,chosen_code,nat_code,user_id,status,description`);
    return r ?? null;
  },
  async events(companyId, decision) {
    return (await rest<Record<string, unknown>[]>(`app_decision_events?company_id=eq.${q(companyId)}${decision ? `&decision_id=eq.${q(decision)}` : ""}&select=*&order=created_at.desc&limit=1000`)).map(toEvent);
  },
  async addEvent(e) {
    await rest("app_decision_events", { method: "POST", body: e, prefer: "return=minimal" });
  },
  async seeEvents(companyId, decision, at) {
    await rest(`app_decision_events?company_id=eq.${q(companyId)}&decision_id=eq.${q(decision)}&seen_at=is.null`, { method: "PATCH", body: { seen_at: at }, prefer: "return=minimal" });
  },
  async resolve(actor, id, chosen, nat, note, fix) {
    const [r] = await rest<Record<string, unknown>[]>(`app_decisions?id=eq.${q(id)}&company_id=eq.${q(actor.companyId)}&status=eq.review&select=*,${NAMES}`, {
      method: "PATCH",
      body: { status: "resolved", chosen_code: chosen, nat_code: nat, note, resolved_at: new Date().toISOString(), resolved_by: actor.id, changed_from: fix?.from ?? null, change_reason: fix?.why ?? null },
      prefer: "return=representation",
    });
    return r ? toDecision(r) : null;
  },
};

function repo(): Repo {
  assertStorage();
  return remote() ? supabase : sqlite;
}

/**
 * Saves all rows or none. A row whose id is already stored is skipped, so sending twice is safe.
 * Rows belong to the workspace they were made in; with every workspace open, to the brokerage's own work.
 */
export async function saveRows(actor: Actor, rows: unknown, ws: Workspace = ALL): Promise<number> {
  if (!Array.isArray(rows) || rows.length === 0 || rows.length > MAX_ROWS) {
    throw new DecisionError("Буруу мэдээлэл: мөрүүд", 422);
  }
  const added = await repo().insert(actor, actor.role === "client" ? (actor.clientId ?? null) : ws.kind === "client" ? ws.id : null, rows.map((r) => clean(r, actor.role)));
  // A declarant's own open codes go straight to a senior, with the reason if one was given.
  const sent = actor.role === "broker" ? (rows as { id: string; status: string; why?: unknown }[]).filter((r) => r.status === "review" && isEscalateReason(r.why)) : [];
  if (sent.length > 0) {
    const told = new Set((await repo().events(actor.companyId)).map((e) => e.decision_id));
    for (const r of sent) if (!told.has(r.id)) await addEvent(actor, r.id, "escalate", "", { reason: r.why as EscalateReason });
  }
  return added;
}

/** A client's row without what is the company's own: how the AI got there, who checked it, and the checker's note. */
const forClient = (d: Decision): Decision => ({
  ...d,
  candidates: [],
  note: d.status === "resolved" ? null : d.note,
  resolved_by: null,
  resolved_by_name: null,
  model: null,
  prompt_version: null,
  confidence: null,
  reason: null,
  changed_from: null,
  change_reason: null,
});

/** A client user sees their company's workspace; one without a company (older accounts) sees their own rows. */
export const mineOf = (actor: Actor): Mine => ({ userId: actor.id, clientId: actor.clientId ?? null });

/**
 * The company's rows, newest first. A client sees only their own workspace. For the review queue a declarant
 * gets only what clients and sales sent, since a declarant's own rows go up to a senior.
 */
export async function listRows(actor: Actor, status?: DecisionStatus, limit = 200, ws: Workspace = ALL): Promise<Decision[]> {
  const rows = await repo().list({
    companyId: actor.companyId,
    ...(actor.role === "client" ? { mine: mineOf(actor) } : { clientId: scope(ws) }),
    status,
    senders: status === "review" && actor.role === "broker" ? ["client", "sales"] : undefined,
    limit: Math.max(1, Math.min(limit, 1000)),
  });
  return actor.role === "client" ? rows.map(forClient) : rows;
}

/** Latest approved codes, for the memory. Staff learn from every client; a client only from their own workspace. */
export function memoryRows(actor: Actor, limit = 5000): Promise<Memory[]> {
  return repo().memory({ companyId: actor.companyId, ...(actor.role === "client" ? { mine: mineOf(actor) } : {}), limit: Math.max(1, Math.min(limit, 20_000)) });
}

export const STATS_DAYS = 30;

/** The company's last 30 days, for the dashboards of those who see all of it. */
export async function recentFacts(actor: Actor, now = Date.now(), ws: Workspace = ALL): Promise<Fact[]> {
  if (actor.role === "client") throw new DecisionError("Энэ үйлдлийг хийх эрхгүй байна.", 403);
  return repo().facts({ companyId: actor.companyId, clientId: scope(ws), limit: 5000 }, new Date(now - STATS_DAYS * 86_400_000).toISOString());
}

/**
 * Settles a row sent for checking. Only once, and only by someone allowed to check that sender's rows.
 * Without `nat` the sender's 8-digit code stays, if it still belongs to the chosen 6 digits.
 */
export async function resolveRow(actor: Actor, id: string, chosen: string, note: string | null, nat: string | null = null, why: unknown = null): Promise<Decision> {
  if (!HS6.test(chosen)) throw new DecisionError("Буруу мэдээлэл: код", 422);
  if (note !== null && note.length > 1000) throw new DecisionError("Буруу мэдээлэл: тэмдэглэл", 422);
  if (!can(actor.role, "review")) throw new DecisionError("Энэ үйлдлийг хийх эрхгүй байна.", 403);
  const { row, holder, asker } = await handover(actor, id);
  if (actor.role === "broker" && holder === "senior") throw new DecisionError("Энэ барааг ахлах мэргэжилтэн шийднэ.", 403);
  inReview(row);
  // Every settled code is a real 8-digit one, under the 6 digits it stands with.
  if (natsOf(chosen).length === 0) throw new DecisionError("БТКУС-д ийм 6 оронтой код алга.", 422);
  if (nat !== null && natFor(chosen, nat) !== nat) throw new DecisionError("8 оронтой код энэ 6 оронтой кодод хамаарахгүй байна.", 422);
  const full = nat ?? natFor(chosen, row.nat_code);
  if (!full) throw new DecisionError("8 оронтой кодоо сонгоно уу.", 422);
  const fixes = isCorrection({ code: row.chosen_code, nat: row.nat_code }, { code: chosen, nat: full });
  if (fixes && !isChangeReason(why)) throw new DecisionError("Кодыг яагаад зассанаа сонгоно уу.", 422);
  if (fixes && why === "other" && !note) throw new DecisionError("Засварын шалтгаанаа тэмдэглэлд бичнэ үү.", 422);
  const from = row.nat_code?.startsWith(row.chosen_code) ? row.nat_code : row.chosen_code;
  const done = await repo().resolve(actor, id, chosen, full, note, fixes ? { from, why: why as ChangeReason } : null);
  if (!done) throw new DecisionError("Энэ барааг аль хэдийн хянасан байна. Жагсаалтаа шинэчилнэ үү.", 409);
  // The declarant who asked is told how it ended.
  if (holder === "senior" && asker && asker !== actor.id) await addEvent(actor, id, "resolve", [fixes && CHANGE_REASON[why as ChangeReason], note].filter(Boolean).join(". "));
  return done;
}

/** A code in the company with whose turn it is, and the declarant who handed it to a senior, if one did. */
async function handover(actor: Actor, id: string) {
  const row = ID.test(id) ? await repo().head(id, actor.companyId) : null;
  if (!row) throw new DecisionError("Бараа олдсонгүй.", 404);
  const events = await repo().events(actor.companyId, id);
  const sender = isRole(row.submitted_role) ? row.submitted_role : "broker";
  const asker = events.find((e) => e.kind === "escalate")?.user_id ?? (sender === "broker" ? row.user_id : null);
  return { row, holder: holderOf(sender, events[0]?.kind), asker };
}

const addEvent = (actor: Actor, decision: string, kind: EventKind, text: string, { reason = null, missing = [] }: { reason?: EscalateReason | null; missing?: MissingFact[] } = {}) =>
  repo().addEvent({ id: randomUUID(), company_id: actor.companyId, decision_id: decision, user_id: actor.id, kind, text, created_at: new Date().toISOString(), seen_at: null, reason, missing });

const words = (text: string) => {
  const t = text.trim();
  if (!t || t.length > 1000) throw new DecisionError("Тайлбараа бичнэ үү.", 422);
  return t;
};
const inReview = (row: Head) => {
  if (row.status !== "review") throw new DecisionError("Энэ барааг аль хэдийн хянасан байна. Жагсаалтаа шинэчилнэ үү.", 409);
};

const factsOf = (v: unknown): MissingFact[] => (Array.isArray(v) ? [...new Set(v.filter(isMissingFact))] : []);

/** What goes with a hand-over: the reason, what is not known, and a few words. */
export type Words = { reason?: unknown; missing?: unknown; text: string };

/** A declarant hands a code to a senior and says why, or adds to what they said. Returns the product and the reason, for the action log. */
export async function escalateRow(actor: Actor, id: string, w: Words): Promise<string> {
  if (actor.role !== "broker") throw new DecisionError("Энэ үйлдлийг хийх эрхгүй байна.", 403);
  const { row, holder, asker } = await handover(actor, id);
  inReview(row);
  if (holder === "senior" && asker !== actor.id) throw new DecisionError("Энэ бараа ахлахад байна.", 409);
  if (!isEscalateReason(w.reason)) throw new DecisionError("Шилжүүлэх шалтгаанаа сонгоно уу.", 422);
  const text = w.reason === "other" || w.text.trim() ? words(w.text) : "";
  await addEvent(actor, id, "escalate", text, { reason: w.reason, missing: factsOf(w.missing) });
  return `${row.description.slice(0, 120)}: ${ESCALATE_REASON[w.reason]}`;
}

/** A senior hands it back with an answer: the declarant settles it. */
export async function returnRow(actor: Actor, id: string, w: Words): Promise<string> {
  if (actor.role !== "senior") throw new DecisionError("Энэ үйлдлийг хийх эрхгүй байна.", 403);
  const text = words(w.text);
  const { row, holder } = await handover(actor, id);
  inReview(row);
  if (holder !== "senior") throw new DecisionError("Энэ бараа мэдүүлэгчид байна.", 409);
  await addEvent(actor, id, "return", text, { missing: factsOf(w.missing) });
  return `${row.description.slice(0, 120)}: ${text}`;
}

/** For the server's own use: the company's recent hand-overs, newest first. */
export const listEvents = (companyId: string) => repo().events(companyId);
export const seeEvents = (companyId: string, decision: string) => repo().seeEvents(companyId, decision, new Date().toISOString());
