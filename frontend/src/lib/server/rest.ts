// The live site's company data in Supabase (docs/supabase_v3_company_login.sql), through its REST API.
// Server only: the secret key never reaches the browser. Without it, the local SQLite file is used.

/** The REST base: Supabase's /rest/v1, or JINCHIN_REST_URL for a local PostgREST in tests. */
function base(): string | null {
  if (process.env.JINCHIN_REST_URL) return process.env.JINCHIN_REST_URL.replace(/\/$/, "");
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  return url ? `${url.replace(/\/$/, "")}/rest/v1` : null;
}

const key = () => process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || "";

/** True when company data lives in Supabase rather than in the local file. */
export const remote = (): boolean => !!key() && !!base();

/** On Vercel the local file cannot be written, so a missing key must fail loudly, not fall back. */
export function assertStorage(): void {
  if (process.env.VERCEL && !remote()) throw new Error("SUPABASE_SECRET_KEY is not set: company data has nowhere to go.");
}

export class RestError extends Error {
  status: number;
  /** Postgres error code, e.g. 23505 for a duplicate. */
  code: string | null;

  constructor(message: string, status: number, code: string | null) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export async function rest<T>(path: string, init: { method?: string; body?: unknown; prefer?: string } = {}): Promise<T> {
  const k = key();
  const headers: Record<string, string> = { apikey: k, Accept: "application/json" };
  // Older service-role keys are JWTs and go in Authorization too; the newer sb_secret_ keys go in apikey alone.
  if (k.startsWith("eyJ")) headers.Authorization = `Bearer ${k}`;
  if (init.body !== undefined) headers["Content-Type"] = "application/json";
  if (init.prefer) headers.Prefer = init.prefer;
  const res = await fetch(`${base()}/${path}`, {
    method: init.method ?? "GET",
    headers,
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
    cache: "no-store",
  });
  const text = await res.text();
  if (!res.ok) {
    let message = `Supabase ${res.status}`;
    let code: string | null = null;
    try {
      const j = JSON.parse(text);
      message = j.message ?? message;
      code = j.code ?? null;
    } catch {}
    throw new RestError(message, res.status, code);
  }
  return (text ? JSON.parse(text) : null) as T;
}

/** A value for a PostgREST filter, e.g. eq.<value>. */
export const q = (v: string | number) => encodeURIComponent(String(v));
