// Demo requests from the public start page. Nobody in the app reads them: they belong to the site's owner,
// not to any company's admin. The owner opens the table itself (docs/supabase_v6_demo_requests.sql).
import { randomUUID } from "node:crypto";
import { getDb } from "./db";
import { assertStorage, remote, rest } from "./rest";
import { VOLUMES } from "../landing-copy";
import { normalEmail, UserError } from "./users";

export type DemoRequest = { name: string; company: string; email: string; phone: string; volume: string; message: string };

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function saveDemoRequest(r: DemoRequest): Promise<void> {
  const name = r.name.trim();
  const company = r.company.trim();
  const email = normalEmail(r.email);
  const phone = r.phone.trim();
  const message = r.message.trim();
  if (!name || !company) throw new UserError("Нэр, компаниа бичнэ үү.");
  if (!EMAIL.test(email)) throw new UserError("Имэйл хаяг буруу байна.");
  if (name.length > 100 || company.length > 100 || email.length > 200 || phone.length > 40) throw new UserError("Хэт урт байна. Богиносгоно уу.");
  if (message.length > 1000) throw new UserError("Тайлбар 1000 тэмдэгтээс хэтрэхгүй байх ёстой.");

  // Only what the form offers; anything else is dropped, not refused.
  const volume = VOLUMES.find((v) => v === r.volume) ?? null;

  assertStorage();
  const row = { id: randomUUID(), name, company, email, phone: phone || null, monthly_volume: volume, message: message || null, created_at: new Date().toISOString() };
  if (remote()) {
    await rest("app_demo_requests", { method: "POST", body: row, prefer: "return=minimal" });
    return;
  }
  getDb()
    .prepare("INSERT INTO demo_requests (id, name, company, email, phone, monthly_volume, message, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
    .run(row.id, row.name, row.company, row.email, row.phone, row.monthly_volume, row.message, row.created_at);
}
