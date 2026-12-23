// What went wrong on the server, told apart: a database that is behind the code, one that does not answer, or a fault of
// the site itself. Each needs someone else to act, so they must not read the same.
import { assertStorage, remote, rest, RestError } from "./rest";

/** Every SQL file the live site needs, in the order they are run, and something only that file adds. */
export const SCHEMA = [
  { file: "supabase_v3_company_login.sql", path: "app_users?select=id" },
  { file: "supabase_v4_shipments.sql", path: "app_shipments?select=id" },
  { file: "supabase_v6_demo_requests.sql", path: "app_demo_requests?select=id" },
  { file: "supabase_v7_clarifications.sql", path: "app_shipment_messages?select=reply_to" },
  { file: "supabase_v8_review.sql", path: "app_decision_events?select=id" },
  { file: "supabase_v9_reasons.sql", path: "app_decisions?select=change_reason" },
  { file: "supabase_v10_coordinator.sql", path: "app_quotes?select=id" },
  { file: "supabase_v11_admin.sql", path: "app_companies?select=quote_days" },
] as const;

// Postgres: no such table, no such column. PostgREST: no such function, table, column or relation.
const GAP = new Set(["42P01", "42703", "42883", "PGRST200", "PGRST202", "PGRST204", "PGRST205"]);
export const isSchemaGap = (e: unknown): boolean => (e instanceof RestError ? GAP.has(e.code ?? "") : e instanceof Error && /no such (table|column)|has no column named/.test(e.message));

export type Problem = { kind: "schema" | "database" | "site"; status: 500 | 502 | 503; detail: string };

export function problemOf(e: unknown): Problem {
  if (isSchemaGap(e)) return { kind: "schema", status: 503, detail: "Мэдээллийн сангийн бүтэц сайтын хувилбараас хоцорсон байна. Админ «Компани» хуудаснаас аль файлыг ажиллуулахыг харна." };
  if (e instanceof RestError) return { kind: "database", status: 502, detail: "Мэдээллийн сан хүсэлтийг хүлээж авсангүй. Дараа дахин оролдоно уу." };
  // fetch() throws a TypeError with a cause when it reaches nobody.
  if (e instanceof TypeError && e.cause) return { kind: "database", status: 502, detail: "Мэдээллийн сантай холбогдож чадсангүй. Дараа дахин оролдоно уу." };
  return { kind: "site", status: 500, detail: "Сайт дээр алдаа гарлаа. Дахин оролдоно уу." };
}

/** Answers a request that failed in a way nobody planned for. The number in the message finds it in the server log. */
export function failed(what: string, e: unknown): Response {
  const p = problemOf(e);
  const ref = Math.random().toString(36).slice(2, 8).toUpperCase();
  console.error(`[${ref}] ${what} failed (${p.kind})`, e);
  return Response.json({ detail: `${p.detail} Алдааны дугаар: ${ref}.` }, { status: p.status });
}

export type StorageState = { where: "local" | "supabase"; /** Files that were not run. */ missing: string[]; /** It could not be asked. */ down: boolean };

/** Whether the database has everything this version of the site needs. The local file updates itself. */
export async function storageState(): Promise<StorageState> {
  assertStorage();
  if (!remote()) return { where: "local", missing: [], down: false };
  const found = await Promise.all(
    SCHEMA.map(({ file, path }) =>
      rest(`${path}&limit=1`).then(
        () => null,
        (e) => {
          if (isSchemaGap(e)) return { file };
          // Permission denied still means the table is there: the server may only add demo requests, never read them.
          if (e instanceof RestError && e.code === "42501") return null;
          console.error(`[storage] ${file} check failed`, e);
          return { file: null };
        },
      ),
    ),
  );
  return { where: "supabase", missing: found.flatMap((f) => (f?.file ? [f.file] : [])), down: found.some((f) => f && f.file === null) };
}
