// A company's approved and sent-for-checking codes. Every call is scoped to the actor's company and role.
// The rules live here once; the rows live in Supabase on the live site, or in the local SQLite file.
import { can, canResolve, isRole, type Role } from "../roles";
import type { Decision, DecisionStatus } from "../decisions";
import { getDb } from "./db";
import { assertStorage, q, remote, rest } from "./rest";
import { listClients } from "./users";

export type Actor = { id: string; companyId: string; role: Role; /** A client user's company. */ clientId?: string | null };

/**
 * Whose work a list shows or a save belongs to. Staff choose it (the workspace switcher, cookie
 * jinchin_ws): every client, the brokerage's own work, or one client company. A client user always works in
 * their company's workspace.
 */
export type Workspace = { kind: "all" } | { kind: "own" } | { kind: "client"; id: string };

/** The workspace a request asks for, checked: a client company must be one of this brokerage's. */
export async function workspaceOf(actor: Actor, asked: string | null | undefined): Promise<Workspace> {
  if (actor.role === "client") return actor.clientId ? { kind: "client", id: actor.clientId } : { kind: "own" };
  if (asked === "own") return { kind: "own" };
  if (asked && ID.test(asked) && (await listClients(actor.companyId)).some((c) => c.id === asked)) return { kind: "client", id: asked };
  return { kind: "all" };
}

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
    nat_code: nat,
    model: optStr(o.model, 100),
    prompt_version: optStr(o.prompt_version, 100),
    tariff_edition: optStr(o.tariff_edition, 100),
    confidence,
    reason: optStr(o.reason, 4000),
  };
}

/** clientId: undefined for every workspace, null for the brokerage's own work, an id for one client company. */
type Filter = { companyId: string; userId?: string; clientId?: string | null; status?: DecisionStatus; senders?: Role[]; limit: number };
type Memory = { description: string; chosen_code: string };

/** Where the rows are kept. */
type Repo = {
  /** Inserts the rows that are not stored yet, all or none; returns how many were new. */
  insert(actor: Actor, clientId: string | null, rows: Clean[]): Promise<number>;
  list(f: Filter): Promise<Decision[]>;
  memory(f: Filter): Promise<Memory[]>;
  head(id: string, companyId: string): Promise<{ status: string; submitted_role: unknown } | null>;
  /** Settles a row still in review; null when it is not (any more). */
  resolve(actor: Actor, id: string, chosen: string, note: string | null): Promise<Decision | null>;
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
    candidates: typeof r.candidates === "string" ? JSON.parse(r.candidates) : (r.candidates as Decision["candidates"]),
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
  };
}

const SQL = `SELECT d.*, u.name AS created_by_name, r.name AS resolved_by_name, cl.name AS client_name
  FROM decisions d JOIN users u ON u.id = d.user_id LEFT JOIN users r ON r.id = d.resolved_by LEFT JOIN clients cl ON cl.id = d.client_id`;

/** SQL conditions for a filter, shared by the list and the memory. */
function sqlWhere(f: Filter, alias = "d."): { where: string[]; args: (string | number)[] } {
  const where = [`${alias}company_id = ?`];
  const args: (string | number)[] = [f.companyId];
  if (f.userId) {
    where.push(`${alias}user_id = ?`);
    args.push(f.userId);
  }
  if (f.clientId === null) where.push(`${alias}client_id IS NULL`);
  else if (f.clientId) {
    where.push(`${alias}client_id = ?`);
    args.push(f.clientId);
  }
  return { where, args };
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
    if (f.status) {
      where.push("d.status = ?");
      args.push(f.status);
    }
    if (f.senders) {
      where.push(`d.submitted_role IN (${f.senders.map(() => "?").join(",")})`);
      args.push(...f.senders);
    }
    args.push(f.limit);
    return getDb()
      .prepare(`${SQL} WHERE ${where.join(" AND ")} ORDER BY d.created_at DESC, d.rowid DESC LIMIT ?`)
      .all(...args)
      .map(toDecision);
  },
  async memory(f) {
    const { where, args } = sqlWhere(f, "");
    return getDb()
      .prepare(
        `SELECT description, chosen_code FROM decisions WHERE ${where.join(" AND ")} AND status IN ('accepted','resolved')
         ORDER BY created_at DESC, rowid DESC LIMIT ?`,
      )
      .all(...args, f.limit)
      .map((r) => ({ description: String(r.description), chosen_code: String(r.chosen_code) }));
  },
  async head(id, companyId) {
    const r = getDb().prepare("SELECT status, submitted_role FROM decisions WHERE id = ? AND company_id = ?").get(id, companyId);
    return r ? { status: String(r.status), submitted_role: r.submitted_role } : null;
  },
  async resolve(actor, id, chosen, note) {
    const r = getDb()
      .prepare(
        "UPDATE decisions SET status = 'resolved', chosen_code = ?, note = ?, resolved_at = ?, resolved_by = ? WHERE id = ? AND company_id = ? AND status = 'review'",
      )
      .run(chosen, note, new Date().toISOString(), actor.id, id, actor.companyId);
    if (Number(r.changes) === 0) return null;
    return toDecision(getDb().prepare(`${SQL} WHERE d.id = ?`).get(id)!);
  },
};

const NAMES = "creator:app_users!app_decisions_user_fk(name),resolver:app_users!app_decisions_resolver_fk(name),client:app_clients(name)";

/** PostgREST filters for a filter, shared by the list and the memory. */
function restWhere(f: Filter): string[] {
  const parts = [`company_id=eq.${q(f.companyId)}`];
  if (f.userId) parts.push(`user_id=eq.${q(f.userId)}`);
  if (f.clientId === null) parts.push("client_id=is.null");
  else if (f.clientId) parts.push(`client_id=eq.${q(f.clientId)}`);
  return parts;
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
    const parts = restWhere(f);
    if (f.status) parts.push(`status=eq.${q(f.status)}`);
    if (f.senders) parts.push(`submitted_role=in.(${f.senders.join(",")})`);
    const rows = await rest<Record<string, unknown>[]>(`app_decisions?${parts.join("&")}&select=*,${NAMES}&order=created_at.desc,seq.desc&limit=${f.limit}`);
    return rows.map(toDecision);
  },
  async memory(f) {
    return rest<Memory[]>(
      `app_decisions?${restWhere(f).join("&")}&status=in.(accepted,resolved)&select=description,chosen_code&order=created_at.desc,seq.desc&limit=${f.limit}`,
    );
  },
  async head(id, companyId) {
    const [r] = await rest<{ status: string; submitted_role: unknown }[]>(`app_decisions?id=eq.${q(id)}&company_id=eq.${q(companyId)}&select=status,submitted_role`);
    return r ?? null;
  },
  async resolve(actor, id, chosen, note) {
    const [r] = await rest<Record<string, unknown>[]>(`app_decisions?id=eq.${q(id)}&company_id=eq.${q(actor.companyId)}&status=eq.review&select=*,${NAMES}`, {
      method: "PATCH",
      body: { status: "resolved", chosen_code: chosen, note, resolved_at: new Date().toISOString(), resolved_by: actor.id },
      prefer: "return=representation",
    });
    return r ? toDecision(r) : null;
  },
};

function repo(): Repo {
  assertStorage();
  return remote() ? supabase : sqlite;
}

/** The rows a workspace holds: a client company's, the brokerage's own (null), or every one (undefined). */
const scope = (ws: Workspace): string | null | undefined => (ws.kind === "client" ? ws.id : ws.kind === "own" ? null : undefined);

/**
 * Saves all rows or none. A row whose id is already stored is skipped, so sending twice is safe.
 * Rows belong to the workspace they were made in; with every workspace open, to the brokerage's own work.
 */
export async function saveRows(actor: Actor, rows: unknown, ws: Workspace = { kind: "all" }): Promise<number> {
  if (!Array.isArray(rows) || rows.length === 0 || rows.length > MAX_ROWS) {
    throw new DecisionError("Буруу мэдээлэл: мөрүүд", 422);
  }
  const list = rows.map((r) => clean(r, actor.role));
  return repo().insert(actor, ws.kind === "client" ? ws.id : null, list);
}

/** A client user sees their company's workspace; one without a company (older accounts) sees their own rows. */
function forClient(actor: Actor): Pick<Filter, "userId" | "clientId"> {
  return actor.clientId ? { clientId: actor.clientId } : { userId: actor.id };
}

/**
 * The company's rows, newest first. A client sees only their own. For the review queue a declarant
 * gets only what clients and sales sent, since a declarant's own rows go up to a senior.
 */
export function listRows(actor: Actor, status?: DecisionStatus, limit = 200, ws: Workspace = { kind: "all" }): Promise<Decision[]> {
  return repo().list({
    companyId: actor.companyId,
    ...(actor.role === "client" ? forClient(actor) : { clientId: scope(ws) }),
    status,
    senders: status === "review" && actor.role === "broker" ? ["client", "sales"] : undefined,
    limit: Math.max(1, Math.min(limit, 1000)),
  });
}

/** Latest approved codes, for the memory. Staff learn from every client; a client only from their own workspace. */
export function memoryRows(actor: Actor, limit = 5000): Promise<Memory[]> {
  return repo().memory({
    companyId: actor.companyId,
    ...(actor.role === "client" ? forClient(actor) : {}),
    limit: Math.max(1, Math.min(limit, 20_000)),
  });
}

/** Settles a row sent for checking. Only once, and only by someone allowed to check that sender's rows. */
export async function resolveRow(actor: Actor, id: string, chosen: string, note: string | null): Promise<Decision> {
  if (!HS6.test(chosen)) throw new DecisionError("Буруу мэдээлэл: код", 422);
  if (note !== null && note.length > 1000) throw new DecisionError("Буруу мэдээлэл: тэмдэглэл", 422);
  if (!ID.test(id)) throw new DecisionError("Бараа олдсонгүй.", 404);
  const row = await repo().head(id, actor.companyId);
  if (!row) throw new DecisionError("Бараа олдсонгүй.", 404);
  const sender = isRole(row.submitted_role) ? row.submitted_role : "broker";
  if (!canResolve(actor.role, sender)) throw new DecisionError("Энэ барааг ахлах мэргэжилтэн шийднэ.", 403);
  const done = await repo().resolve(actor, id, chosen, note);
  if (!done) throw new DecisionError("Энэ барааг аль хэдийн хянасан байна. Жагсаалтаа шинэчилнэ үү.", 409);
  return done;
}
