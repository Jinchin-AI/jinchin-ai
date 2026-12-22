// The company's action log: who changed what. Read by an administrator only.
import { randomUUID } from "node:crypto";
import { AUDIT_GROUPS, type AuditAction, type AuditGroup, type AuditRow } from "../audit";
import type { Actor } from "./decisions-store";
import { getDb } from "./db";
import { assertStorage, q, remote, rest } from "./rest";

export type { AuditRow };

const cut = (v: string | null | undefined, max = 500) => (v == null ? null : v.slice(0, max));

/**
 * Written after the action succeeded. A failed write is reported in the server log and never undoes the action.
 * `detail`: what it was done to. `from`, `to`: what changed. `ref`: the page it is about.
 */
export async function audit(actor: Pick<Actor, "id" | "companyId">, action: AuditAction, detail: string, more: { from?: string | null; to?: string | null; ref?: string } = {}): Promise<void> {
  const row = { id: randomUUID(), company_id: actor.companyId, user_id: actor.id, action, detail: detail.slice(0, 500), old_value: cut(more.from), new_value: cut(more.to), ref: cut(more.ref, 200), created_at: new Date().toISOString() };
  try {
    assertStorage();
    if (remote()) await rest("app_audit", { method: "POST", body: row, prefer: "return=minimal" });
    else {
      getDb()
        .prepare("INSERT INTO audit (id, company_id, user_id, action, detail, old_value, new_value, ref, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
        .run(row.id, row.company_id, row.user_id, row.action, row.detail, row.old_value, row.new_value, row.ref, row.created_at);
    }
  } catch (e) {
    console.error("audit log write failed", e);
  }
}

export type AuditFilter = { limit?: number; group?: AuditGroup | null; user?: string | null; /** Only entries older than this moment. */ before?: string | null };

/** Newest first. */
export async function listAudit(companyId: string, { limit = 100, group, user, before }: AuditFilter = {}): Promise<AuditRow[]> {
  assertStorage();
  const actions: readonly string[] | null = group ? AUDIT_GROUPS[group].actions : null;
  if (remote()) {
    const more = [actions && `&action=in.(${actions.join(",")})`, user && `&user_id=eq.${q(user)}`, before && `&created_at=lt.${q(before)}`].filter(Boolean).join("");
    return rest<AuditRow[]>(`app_audit?company_id=eq.${q(companyId)}${more}&select=id,user_id,action,detail,old_value,new_value,ref,created_at&order=created_at.desc&limit=${limit}`);
  }
  const where = ["company_id = ?"];
  const args: (string | number)[] = [companyId];
  if (actions) {
    where.push(`action IN (${actions.map(() => "?").join(",")})`);
    args.push(...actions);
  }
  if (user) {
    where.push("user_id = ?");
    args.push(user);
  }
  if (before) {
    where.push("created_at < ?");
    args.push(before);
  }
  return getDb()
    .prepare(`SELECT id, user_id, action, detail, old_value, new_value, ref, created_at FROM audit WHERE ${where.join(" AND ")} ORDER BY created_at DESC, rowid DESC LIMIT ?`)
    .all(...args, limit) as unknown as AuditRow[];
}
