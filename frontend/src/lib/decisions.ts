// A company's code decisions, kept by this site's server (/api/decisions, src/lib/server/decisions-store.ts).
// Батлах -> status "accepted", Хянуулах -> "review", whoever may check it closes the review -> "resolved".
// The server takes the company and the person from the login and decides what each role may do.

import { untilAborted, type Candidate, type ClassifyResult } from "./api";
import { memoryKey, type MemoryEntry } from "./memory";
import type { Role } from "./roles";
import type { ChangeReason, EscalateReason, MissingFact } from "./review-reasons";
import type { Review } from "./server/review";

export type DecisionStatus = "accepted" | "review" | "resolved";

export type Decision = {
  id: string;
  created_at: string;
  description: string;
  suggested_code: string;
  chosen_code: string;
  changed: boolean;
  status: DecisionStatus;
  candidates: Candidate[];
  note: string | null;
  resolved_at: string | null;
  user_id?: string | null;
  resolved_by?: string | null;
  nat_code?: string | null;
  model?: string | null;
  prompt_version?: string | null;
  tariff_edition?: string | null;
  confidence?: number | null;
  reason?: string | null;
  /** Who saved it and in which role, and who settled it. */
  created_by_name?: string | null;
  resolved_by_name?: string | null;
  submitted_role?: Role | null;
  /** The code as it was sent (6 or 8 digits) and why whoever checked it chose another. Null when it was not corrected. */
  changed_from?: string | null;
  change_reason?: ChangeReason | null;
};

type Audit = Pick<Decision, "nat_code" | "model" | "prompt_version" | "tariff_edition" | "confidence" | "reason">;

export type NewDecision = Pick<Decision, "description" | "suggested_code" | "chosen_code" | "status" | "candidates"> & {
  /** From newId(). Give the same id when saving again after an error, so there is never a second record. */
  id?: string;
  note?: string | null;
  /** Of a declarant's row that goes to a senior: why. */
  why?: EscalateReason;
} & Partial<Audit>;

/** Random UUID (v4). crypto.randomUUID() is missing on plain http, e.g. a phone testing the dev site. */
export function newId(): string {
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  return [...b].map((x) => x.toString(16).padStart(2, "0")).join("").replace(/^(.{8})(.{4})(.{4})(.{4})/, "$1-$2-$3-$4-");
}

/** Audit fields of a classify result, for saving with the broker's decision. */
export function auditOf(
  result: Pick<ClassifyResult, "model" | "prompt_version" | "tariff_edition" | "confidence" | "reason">,
  nat_code: string | null,
): Audit {
  return {
    nat_code,
    model: result.model ?? null,
    prompt_version: result.prompt_version ?? null,
    tariff_edition: result.tariff_edition ?? null,
    confidence: result.confidence ?? null,
    reason: result.reason ?? null,
  };
}

export class StorageError extends Error {}

const TIMEOUT = 20_000;
/** Classification waits for the memory, and works without it. */
const MEMORY_TIMEOUT = 8_000;

/** Run `work`, but never wait longer than `ms` for a server that does not answer. */
async function within<T>(ms: number, work: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const signal = AbortSignal.timeout(ms);
  try {
    return await untilAborted(work(signal), signal);
  } catch (e) {
    if (!signal.aborted) throw e;
    throw new StorageError("Мэдээллийн сан хариу өгсөнгүй. Дараа дахин оролдоно уу.");
  }
}

/** One call to the site's own server, with every failure turned into a StorageError with a plain message. */
function call<T>(ms: number, path: string, init?: RequestInit): Promise<T> {
  return within(ms, async (signal) => {
    let res: Response;
    try {
      res = await fetch(path, { ...init, signal, cache: "no-store" });
    } catch (e) {
      if (signal.aborted) throw e;
      throw new StorageError("Мэдээллийн сантай холбогдож чадсангүй. Интернэт холболтоо шалгана уу.");
    }
    if (res.status === 401 && res.headers.get("x-jinchin-signin")) {
      if (typeof window !== "undefined") {
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination
        window.location.assign(`/login?next=${encodeURIComponent(window.location.pathname)}`);
      }
      throw new StorageError("Нэвтрэх хугацаа дууссан. Дахин нэвтэрнэ үү.");
    }
    const body = (await res.json().catch(() => null)) as { detail?: string } | null;
    if (res.status === 409 || res.status === 403) throw new StorageError(body?.detail ?? "Энэ үйлдлийг хийх боломжгүй.");
    // The server says itself whether it was the database or the site.
    if (res.status >= 500 && body?.detail) throw new StorageError(body.detail);
    if (res.status >= 500) throw new StorageError("Сайт дээр алдаа гарлаа. Дахин оролдоно уу.");
    if (!res.ok) throw new StorageError(`Мэдээллийн сан хүсэлтийг хүлээж авсангүй.${body?.detail ? ` (${body.detail})` : ""}`);
    return body as T;
  });
}

/** The server keeps at most this many per code (decisions-store). A second search can bring 45. */
export const MAX_CANDIDATES = 30;

/** Keep only what the queue needs to re-pick a code: the codes in play, then the best of the rest, in their order;
 *  no similarity noise beyond 3 decimals. */
function slim(candidates: Candidate[], keep: (string | null | undefined)[] = []): Candidate[] {
  const pinned = new Set(keep.filter((c): c is string => !!c));
  let room = MAX_CANDIDATES - candidates.filter((c) => pinned.has(c.hs6)).length;
  return candidates.filter((c) => pinned.has(c.hs6) || room-- > 0).map(({ rank, hs6, text, text_mn, similarity }) => ({
    rank,
    hs6,
    text,
    ...(text_mn ? { text_mn } : {}),
    similarity: Math.round(similarity * 1000) / 1000,
  }));
}

/** Rows as the server takes them. */
export function forServer(rows: NewDecision[]) {
  // Development can use fake replies (src/lib/mocks); those never go into the history.
  if (rows.some((r) => r.model === "mock")) throw new StorageError("Туршилтын хариуг түүхэнд хадгалахгүй.");
  return rows.map((r) => ({ ...r, id: r.id ?? newId(), candidates: slim(r.candidates, [r.suggested_code, r.chosen_code]) }));
}

/**
 * Save all rows or none. A row whose `id` is already stored is skipped: when a save reached the server
 * but its answer was lost, saving again does not add duplicates.
 */
export async function saveDecisions(rows: NewDecision[]): Promise<void> {
  if (rows.length === 0) return;
  const full = forServer(rows);
  await call(TIMEOUT, "/api/decisions", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ rows: full }),
  });
}

export function saveDecision(row: NewDecision): Promise<void> {
  return saveDecisions([row]);
}

export function listDecisions(status?: DecisionStatus, limit = 200): Promise<Decision[]> {
  const q = new URLSearchParams({ limit: String(limit), ...(status ? { status } : {}) });
  return call<Decision[]>(TIMEOUT, `/api/decisions?${q}`);
}

/** The company's memory: the latest approved code for every description approved before. */
export async function loadMemory(): Promise<Map<string, MemoryEntry>> {
  const data = await call<Pick<Decision, "description" | "chosen_code">[]>(MEMORY_TIMEOUT, "/api/memory");
  const memory = new Map<string, MemoryEntry>();
  for (const d of data ?? []) {
    const key = memoryKey(d.description);
    if (!memory.has(key)) memory.set(key, { code: d.chosen_code.trim(), description: d.description });
  }
  return memory;
}

export function resolveDecision(id: string, chosen_code: string, nat_code: string | null, note: string | null, why: ChangeReason | null = null): Promise<Decision> {
  return call<Decision>(TIMEOUT, `/api/decisions/${encodeURIComponent(id)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chosen_code, nat_code, note, ...(why ? { why } : {}) }),
  });
}

export type Choices = { ships: { id: string; name: string; client: string | null }[]; clients: { id: string; name: string }[] };
/** The shipments an invoice can join and the clients it can be for. */
export const loadChoices = () => call<Choices>(TIMEOUT, "/api/shipments");

/** Everything the signed-in person has to check. */
export const loadReview = () => call<Review>(TIMEOUT, "/api/review");

/** One step on one code: ask the client, hand it to a senior, hand it back, or mark a senior's decision as read. */
export const reviewStep = (step: "ask" | "escalate" | "return" | "seen", id: string, text = "", more: { reason?: EscalateReason; missing?: MissingFact[] } = {}) =>
  call<Review>(TIMEOUT, "/api/review", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ step, id, text, ...more }) });

export const STATUS_LABEL: Record<DecisionStatus, string> = {
  accepted: "Батлагдсан",
  review: "Хянуулсан",
  resolved: "Хянасан",
};
