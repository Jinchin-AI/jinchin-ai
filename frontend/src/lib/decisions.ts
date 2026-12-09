// Broker decisions stored in Supabase (table public.decisions, see docs/supabase.sql).
// Батлах -> status "accepted", Хянуулах -> "review", a senior broker closes a review -> "resolved".

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Candidate } from "./api";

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
};

export type NewDecision = Pick<Decision, "description" | "suggested_code" | "chosen_code" | "status" | "candidates"> & {
  note?: string | null;
};

export class StorageError extends Error {}

const URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

let client: SupabaseClient | null = null;

function db(): SupabaseClient {
  if (!URL || !KEY) {
    throw new StorageError("Supabase тохируулаагүй байна (frontend/.env дотор NEXT_PUBLIC_SUPABASE_URL, _PUBLISHABLE_KEY).");
  }
  client ??= createClient(URL, KEY, { auth: { persistSession: false } });
  return client;
}

function fail(error: { message: string; code?: string } | null): never {
  if (error?.code === "PGRST205") {
    throw new StorageError("Supabase дээр decisions хүснэгт үүсээгүй байна (docs/supabase.sql-ийг ажиллуулна).");
  }
  throw new StorageError(error?.message ?? "Хадгалах үед алдаа гарлаа.");
}

/** Keep only what the queue needs to re-pick a code: no similarity noise beyond 3 decimals. */
function slim(candidates: Candidate[]): Candidate[] {
  return candidates.map(({ rank, hs6, text, similarity }) => ({
    rank,
    hs6,
    text,
    similarity: Math.round(similarity * 1000) / 1000,
  }));
}

export async function saveDecisions(rows: NewDecision[]): Promise<Decision[]> {
  if (rows.length === 0) return [];
  const { data, error } = await db()
    .from("decisions")
    .insert(rows.map((r) => ({ ...r, candidates: slim(r.candidates) })))
    .select();
  if (error) fail(error);
  return data as Decision[];
}

export async function saveDecision(row: NewDecision): Promise<Decision> {
  const [saved] = await saveDecisions([row]);
  return saved;
}

export async function listDecisions(status?: DecisionStatus, limit = 200): Promise<Decision[]> {
  let q = db().from("decisions").select("*").order("created_at", { ascending: false }).limit(limit);
  if (status) q = q.eq("status", status);
  const { data, error } = await q;
  if (error) fail(error);
  return data as Decision[];
}

/** Same item, same key: case, spacing and punctuation do not matter. */
export function memoryKey(description: string): string {
  return description.toLowerCase().replace(/[\s.,;:()"'«»\-]+/g, " ").trim();
}

/** The clerk's memory: the latest approved code for every description approved before. */
export async function loadMemory(limit = 5000): Promise<Map<string, string>> {
  const { data, error } = await db()
    .from("decisions")
    .select("description, chosen_code")
    .in("status", ["accepted", "resolved"])
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) fail(error);
  const memory = new Map<string, string>();
  for (const d of (data ?? []) as Pick<Decision, "description" | "chosen_code">[]) {
    const key = memoryKey(d.description);
    if (!memory.has(key)) memory.set(key, d.chosen_code.trim());
  }
  return memory;
}

export async function resolveDecision(id: string, chosen_code: string, note: string | null): Promise<Decision> {
  const { data, error } = await db()
    .from("decisions")
    .update({ status: "resolved", chosen_code, note, resolved_at: new Date().toISOString() })
    .eq("id", id)
    .select()
    .single();
  if (error) fail(error);
  return data as Decision;
}

export const STATUS_LABEL: Record<DecisionStatus, string> = {
  accepted: "Батлагдсан",
  review: "Хянагдаж буй",
  resolved: "Хянаж шийдсэн",
};
