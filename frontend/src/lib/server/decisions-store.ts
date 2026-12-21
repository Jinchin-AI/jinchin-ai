// A company's approved and sent-for-checking codes. Every call is scoped to the actor's company and role.
import { can, canResolve, isRole, type Role } from "../roles";
import type { Decision, DecisionStatus } from "../decisions";
import { getDb } from "./db";

export type Actor = { id: string; companyId: string; role: Role };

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

/** Saves all rows or none. A row whose id is already stored is skipped, so sending twice is safe. */
export function saveRows(actor: Actor, rows: unknown): number {
  if (!Array.isArray(rows) || rows.length === 0 || rows.length > MAX_ROWS) {
    throw new DecisionError("Буруу мэдээлэл: мөрүүд", 422);
  }
  const list = rows.map((r) => clean(r, actor.role));
  const db = getDb();
  const insert = db.prepare(
    `INSERT OR IGNORE INTO decisions (id, company_id, user_id, submitted_role, created_at, description, suggested_code,
       chosen_code, status, candidates, note, nat_code, model, prompt_version, tariff_edition, confidence, reason)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const now = new Date().toISOString();
  let saved = 0;
  db.exec("BEGIN");
  try {
    for (const d of list) {
      const r = insert.run(d.id, actor.companyId, actor.id, actor.role, now, d.description, d.suggested_code, d.chosen_code,
        d.status, JSON.stringify(d.candidates), d.note ?? null, d.nat_code ?? null, d.model ?? null, d.prompt_version ?? null,
        d.tariff_edition ?? null, d.confidence ?? null, d.reason ?? null);
      saved += Number(r.changes);
    }
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
  return saved;
}

const SELECT = `SELECT d.*, u.name AS created_by_name, r.name AS resolved_by_name
  FROM decisions d JOIN users u ON u.id = d.user_id LEFT JOIN users r ON r.id = d.resolved_by`;

function toDecision(r: Record<string, unknown>): Decision {
  const role = isRole(r.submitted_role) ? r.submitted_role : "broker";
  return {
    id: String(r.id),
    created_at: String(r.created_at),
    description: String(r.description),
    suggested_code: String(r.suggested_code),
    chosen_code: String(r.chosen_code),
    changed: r.suggested_code !== r.chosen_code,
    status: r.status as DecisionStatus,
    candidates: JSON.parse(String(r.candidates)),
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
    created_by_name: String(r.created_by_name),
    resolved_by_name: r.resolved_by_name == null ? null : String(r.resolved_by_name),
    submitted_role: role,
  };
}

/**
 * The company's rows, newest first. A client sees only their own. For the review queue a declarant
 * gets only what clients and sales sent, since a declarant's own rows go up to a senior.
 */
export function listRows(actor: Actor, status?: DecisionStatus, limit = 200): Decision[] {
  const where = ["d.company_id = ?"];
  const args: (string | number)[] = [actor.companyId];
  if (actor.role === "client") {
    where.push("d.user_id = ?");
    args.push(actor.id);
  }
  if (status) {
    where.push("d.status = ?");
    args.push(status);
    if (status === "review" && actor.role === "broker") where.push("d.submitted_role IN ('client','sales')");
  }
  args.push(Math.max(1, Math.min(limit, 1000)));
  return getDb()
    .prepare(`${SELECT} WHERE ${where.join(" AND ")} ORDER BY d.created_at DESC, d.rowid DESC LIMIT ?`)
    .all(...args)
    .map(toDecision);
}

/** Latest approved code per description, for the company's memory. */
export function memoryRows(actor: Actor, limit = 5000): { description: string; chosen_code: string }[] {
  return getDb()
    .prepare(
      `SELECT description, chosen_code FROM decisions WHERE company_id = ? AND status IN ('accepted','resolved')
       ORDER BY created_at DESC, rowid DESC LIMIT ?`,
    )
    .all(actor.companyId, Math.max(1, Math.min(limit, 20_000)))
    .map((r) => ({ description: String(r.description), chosen_code: String(r.chosen_code) }));
}

/** Settles a row sent for checking. Only once, and only by someone allowed to check that sender's rows. */
export function resolveRow(actor: Actor, id: string, chosen: string, note: string | null): Decision {
  if (!HS6.test(chosen)) throw new DecisionError("Буруу мэдээлэл: код", 422);
  if (note !== null && note.length > 1000) throw new DecisionError("Буруу мэдээлэл: тэмдэглэл", 422);
  const row = getDb().prepare("SELECT status, submitted_role FROM decisions WHERE id = ? AND company_id = ?").get(id, actor.companyId);
  if (!row) throw new DecisionError("Бараа олдсонгүй.", 404);
  const sender = isRole(row.submitted_role) ? row.submitted_role : "broker";
  if (!canResolve(actor.role, sender)) throw new DecisionError("Энэ барааг ахлах мэргэжилтэн шийднэ.", 403);
  const r = getDb()
    .prepare(
      "UPDATE decisions SET status = 'resolved', chosen_code = ?, note = ?, resolved_at = ?, resolved_by = ? WHERE id = ? AND company_id = ? AND status = 'review'",
    )
    .run(chosen, note, new Date().toISOString(), actor.id, id, actor.companyId);
  if (Number(r.changes) === 0) throw new DecisionError("Энэ барааг аль хэдийн хянасан байна. Жагсаалтаа шинэчилнэ үү.", 409);
  return toDecision(getDb().prepare(`${SELECT} WHERE d.id = ?`).get(id)!);
}
