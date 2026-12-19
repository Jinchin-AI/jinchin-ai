// Which invoice rows go to the history after an Excel download, and how a failed save is repeated safely.

import { answersOf } from "./clarify";
import { auditOf, newId, type NewDecision } from "./decisions";
import type { Row } from "./rows";

/** A row to save. `decision.id` is fixed here, so sending it twice cannot make two records. */
export type Unsaved = { index: number; sig: string; decision: NewDecision & { id: string } };

/** What was decided for a row. A new record is needed only when this changes. */
const sigOf = (r: Row) => `${r.nat ?? r.code}|${r.state}`;

/**
 * Rows whose decision is not in the history yet: ready -> accepted, sent to senior -> review.
 * `saved` holds the last saved sig per row. `unsaved` is the last save that failed; the same decision keeps its id.
 */
export function toSave(rows: Row[], saved: Record<number, string>, unsaved: Unsaved[]): Unsaved[] {
  return rows.flatMap((r, index) => {
    const sig = sigOf(r);
    if (r.state === "check" || saved[index] === sig || (r.state === "ready" && r.fromMemory && !r.edited)) return [];
    const before = unsaved.find((u) => u.index === index && u.sig === sig);
    if (before) return [before];
    const decision = {
      id: newId(),
      description: r.source,
      suggested_code: r.result.code,
      chosen_code: r.code,
      status: r.state === "senior" ? ("review" as const) : ("accepted" as const),
      candidates: r.result.candidates,
      note: r.clarified?.length ? `Тодруулга: ${answersOf(r.clarified).join(", ")}` : null,
      ...auditOf(r.result, r.nat),
    };
    return [{ index, sig, decision }];
  });
}
