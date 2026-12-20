// Broker decisions stored in Supabase (table public.decisions, see docs/supabase.sql).
// Батлах -> status "accepted", Хянуулах -> "review", a senior broker closes a review -> "resolved".
// Every visitor gets a Supabase anonymous session (no login screen), so each row records who saved
// or resolved it and the database rules (docs/supabase_v2_*.sql) can refuse anonymous-key writes.

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { untilAborted, type Candidate, type ClassifyResult } from "./api";
import { memoryKey, type MemoryEntry } from "./memory";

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
  /** Audit columns (docs/supabase_v2_1_before_deploy.sql); null on rows saved before them. */
  user_id?: string | null;
  resolved_by?: string | null;
  nat_code?: string | null;
  model?: string | null;
  prompt_version?: string | null;
  tariff_edition?: string | null;
  confidence?: number | null;
  reason?: string | null;
};

type Audit = Pick<Decision, "nat_code" | "model" | "prompt_version" | "tariff_edition" | "confidence" | "reason">;
const AUDIT_KEYS = ["nat_code", "model", "prompt_version", "tariff_edition", "confidence", "reason"] as const;

export type NewDecision = Pick<Decision, "description" | "suggested_code" | "chosen_code" | "status" | "candidates"> & {
  /** From newId(). Give the same id when saving again after an error, so there is never a second record. */
  id?: string;
  note?: string | null;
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

const URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

let client: SupabaseClient | null = null;
let session: Promise<string | null> | null = null;

/** The visitor's anonymous user id, signing in once and keeping it in localStorage. */
function signIn(c: SupabaseClient): Promise<string | null> {
  session ??= (async () => {
    try {
      const { data } = await c.auth.getSession();
      if (data.session) return data.session.user.id;
      const { data: anon, error } = await c.auth.signInAnonymously();
      if (error) throw error;
      return anon.user?.id ?? null;
    } catch {
      // Anonymous sign-ins turned off or rate-limited: carry on with the publishable key alone,
      // which works only while the old demo policies are still in place.
      session = null;
      return null;
    }
  })();
  return session;
}

async function db(): Promise<SupabaseClient> {
  if (!URL || !KEY) {
    throw new StorageError("Supabase тохируулаагүй байна (frontend/.env дотор NEXT_PUBLIC_SUPABASE_URL, _PUBLISHABLE_KEY).");
  }
  client ??= createClient(URL, KEY, { auth: { persistSession: true, autoRefreshToken: true, storageKey: "jinchin-auth" } });
  await signIn(client);
  return client;
}

/** PostgREST error for a column the table does not have yet (audit columns before the migration). */
const missingColumn = (error: { code?: string } | null) => error?.code === "PGRST204" || error?.code === "42703";

function fail(error: { message: string; code?: string } | null): never {
  if (error?.code === "PGRST205") {
    throw new StorageError("Supabase дээр decisions хүснэгт үүсгээгүй байна (docs/supabase.sql-ийг ажиллуулна).");
  }
  // No code: the request never got a proper answer (no internet, Supabase paused).
  if (error && !error.code) throw new StorageError("Мэдээллийн сантай холбогдож чадсангүй. Интернэт холболтоо шалгана уу.");
  // The database's own words are in English; keep them in brackets for whoever has to fix it.
  throw new StorageError(`Мэдээллийн сан хүсэлтийг хүлээж авсангүй.${error ? ` (${error.code}: ${error.message})` : ""}`);
}

const TIMEOUT = 20_000;
/** Classification waits for the memory, and works without it. */
const MEMORY_TIMEOUT = 8_000;

/** Run `work`, but never wait longer than `ms` for a database that does not answer. */
async function within<T>(ms: number, work: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const signal = AbortSignal.timeout(ms);
  try {
    return await untilAborted(work(signal), signal);
  } catch (e) {
    if (!signal.aborted) throw e;
    session = null; // the sign-in may be what hangs: start it again next time
    throw new StorageError("Мэдээллийн сан хариу өгсөнгүй. Дараа дахин оролдоно уу.");
  }
}

/** Keep only what the queue needs to re-pick a code: no similarity noise beyond 3 decimals. */
function slim(candidates: Candidate[]): Candidate[] {
  return candidates.map(({ rank, hs6, text, text_mn, similarity }) => ({
    rank,
    hs6,
    text,
    ...(text_mn ? { text_mn } : {}),
    similarity: Math.round(similarity * 1000) / 1000,
  }));
}

/**
 * Save all rows or none. A row whose `id` is already stored is skipped: when a save reached the database
 * but its answer was lost, saving again does not add duplicates.
 */
export async function saveDecisions(rows: NewDecision[]): Promise<void> {
  if (rows.length === 0) return;
  // Development can use fake replies (src/lib/mocks) while connected to the live database.
  if (rows.some((r) => r.model === "mock")) throw new StorageError("Туршилтын хариуг түүхэнд хадгалахгүй.");
  const full = rows.map((r) => ({ ...r, id: r.id ?? newId(), candidates: slim(r.candidates) }));
  await within(TIMEOUT, async (signal) => {
    const c = await db();
    const insert = (data: object[]) =>
      c.from("decisions").upsert(data, { onConflict: "id", ignoreDuplicates: true }).abortSignal(signal);
    let { error } = await insert(full);
    if (missingColumn(error)) {
      // Database not migrated yet: save what the old table holds rather than lose the decision.
      const base = full.map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => !(AUDIT_KEYS as readonly string[]).includes(k))));
      ({ error } = await insert(base));
    }
    if (error) fail(error);
  });
}

export function saveDecision(row: NewDecision): Promise<void> {
  return saveDecisions([row]);
}

export async function listDecisions(status?: DecisionStatus, limit = 200): Promise<Decision[]> {
  return within(TIMEOUT, async (signal) => {
    let q = (await db()).from("decisions").select("*").order("created_at", { ascending: false }).limit(limit);
    if (status) q = q.eq("status", status);
    const { data, error } = await q.abortSignal(signal);
    if (error) fail(error);
    return data as Decision[];
  });
}

/** The clerk's memory: the latest approved code for every description approved before. */
export async function loadMemory(limit = 5000): Promise<Map<string, MemoryEntry>> {
  const data = await within(MEMORY_TIMEOUT, async (signal) => {
    const { data, error } = await (await db())
      .from("decisions")
      .select("description, chosen_code")
      .in("status", ["accepted", "resolved"])
      .order("created_at", { ascending: false })
      .limit(limit)
      .abortSignal(signal);
    if (error) fail(error);
    return data;
  });
  const memory = new Map<string, MemoryEntry>();
  for (const d of (data ?? []) as Pick<Decision, "description" | "chosen_code">[]) {
    const key = memoryKey(d.description);
    if (!memory.has(key)) memory.set(key, { code: d.chosen_code.trim(), description: d.description });
  }
  return memory;
}

export async function resolveDecision(id: string, chosen_code: string, note: string | null): Promise<Decision> {
  return within(TIMEOUT, async (signal) => {
    const c = await db();
    const userId = await signIn(c);
    const patch = { status: "resolved", chosen_code, note, resolved_at: new Date().toISOString() };
    const run = (p: object) => c.from("decisions").update(p).eq("id", id).select().abortSignal(signal).single();
    let { data, error } = await run(userId ? { ...patch, resolved_by: userId } : patch);
    if (missingColumn(error)) ({ data, error } = await run(patch));
    // No row matched: the database lets a review be closed only once.
    if (error?.code === "PGRST116") throw new StorageError("Энэ барааг аль хэдийн хянасан байна. Жагсаалтаа шинэчилнэ үү.");
    if (error) fail(error);
    return data as Decision;
  });
}

export const STATUS_LABEL: Record<DecisionStatus, string> = {
  accepted: "Батлагдсан",
  review: "Ахлах хянана",
  resolved: "Ахлах хянасан",
};
