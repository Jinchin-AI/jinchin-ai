// Dashboard figures from a company's saved codes. Pure, so each number can be tested.
import type { DecisionStatus } from "./decisions";
import type { ChangeReason } from "./review-reasons";
import type { Role } from "./roles";

export type Fact = {
  id: string;
  created_at: string;
  description: string;
  suggested_code: string;
  chosen_code: string;
  status: DecisionStatus;
  confidence: number | null;
  submitted_role: Role;
  user_id: string;
  resolved_by: string | null;
  resolved_at: string | null;
  changed_from?: string | null;
  change_reason?: ChangeReason | null;
};

const settled = (f: Pick<Fact, "status">) => f.status !== "review";
export const changed = (f: Pick<Fact, "suggested_code" | "chosen_code">) => f.suggested_code !== f.chosen_code;

/** Of the codes a person settled, how many kept the AI's 6 digits; null until there is one. */
export function agreement(facts: Fact[]): { settled: number; kept: number; share: number | null } {
  const done = facts.filter(settled);
  const kept = done.filter((f) => !changed(f)).length;
  return { settled: done.length, kept, share: done.length ? kept / done.length : null };
}

const DAY = 86_400_000;
/** Calendar day in Ulaanbaatar (UTC+8, no summer time). */
export const ubDay = (t: number) => new Date(t + 8 * 3_600_000).toISOString().slice(0, 10);

/** Products saved on each of the last `days` days, oldest first, empty days included. */
export function perDay(facts: Pick<Fact, "created_at">[], days: number, now: number): { day: string; n: number }[] {
  const count = new Map<string, number>();
  for (const f of facts) {
    const d = ubDay(Date.parse(f.created_at));
    count.set(d, (count.get(d) ?? 0) + 1);
  }
  return Array.from({ length: days }, (_, i) => {
    const day = ubDay(now - (days - 1 - i) * DAY);
    return { day, n: count.get(day) ?? 0 };
  });
}

/** What each person did: products saved and products settled for others. */
export function workload(facts: Fact[]): Map<string, { saved: number; resolved: number }> {
  const out = new Map<string, { saved: number; resolved: number }>();
  const of = (id: string) => out.get(id) ?? out.set(id, { saved: 0, resolved: 0 }).get(id)!;
  for (const f of facts) {
    of(f.user_id).saved++;
    if (f.resolved_by) of(f.resolved_by).resolved++;
  }
  return out;
}

export type Pair = Pick<Fact, "suggested_code" | "chosen_code"> & { n: number; /** The latest product it happened to. */ example: string };

/** Which codes people keep changing the AI's answer to, the most frequent first. Facts come newest first. */
export function disagreementPairs(facts: Fact[]): Pair[] {
  const out = new Map<string, Pair>();
  for (const f of facts) {
    if (!settled(f) || !changed(f)) continue;
    const key = `${f.suggested_code}>${f.chosen_code}`;
    const p = out.get(key);
    if (p) p.n++;
    else out.set(key, { suggested_code: f.suggested_code, chosen_code: f.chosen_code, n: 1, example: f.description });
  }
  return [...out.values()].sort((a, b) => b.n - a.n);
}

/** Why codes were corrected before they were approved, the most frequent reason first. */
export function correctionReasons(facts: Fact[]): { why: ChangeReason; n: number; example: string }[] {
  const by = Map.groupBy(facts.filter((f) => f.change_reason), (f) => f.change_reason!);
  return [...by].map(([why, l]) => ({ why, n: l.length, example: l[0].description })).sort((a, b) => b.n - a.n);
}
