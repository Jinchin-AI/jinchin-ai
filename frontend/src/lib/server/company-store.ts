// The company's profile and defaults. Everyone in the company may read it; an administrator changes it.
import type { Company, Seller } from "../company";
import { can } from "../roles";
import { PHONE } from "./customers-store";
import { getDb } from "./db";
import type { Actor } from "./decisions-store";
import { assertStorage, q, remote, rest } from "./rest";
import { renameCompany, UserError } from "./users";

type Row = { name: string; reg_no: string | null; phone: string | null; email: string | null; address: string | null; quote_days: number; quote_terms: string | null };
const COLUMNS = "name, reg_no, phone, email, address, quote_days, quote_terms";

export async function getCompany(companyId: string): Promise<Company> {
  assertStorage();
  const r = remote()
    ? (await rest<Row[]>(`app_companies?id=eq.${q(companyId)}&select=${COLUMNS.replaceAll(" ", "")}`))[0]
    : (getDb().prepare(`SELECT ${COLUMNS} FROM companies WHERE id = ?`).get(companyId) as unknown as Row | undefined);
  if (!r) throw new Error("company not found");
  return { name: r.name, regNo: r.reg_no, phone: r.phone, email: r.email, address: r.address, quoteDays: Number(r.quote_days), terms: r.quote_terms };
}

/** What a quote prints about whoever makes it. */
export const sellerOf = ({ name, regNo, phone, email, address, terms }: Company): Seller => ({ name, regNo, phone, email, address, terms });

const FIELDS = { name: "Нэр", regNo: "Регистр", phone: "Утас", email: "Имэйл", address: "Хаяг", quoteDays: "Саналын хугацаа (хоног)", terms: "Саналын нөхцөл" } as const;
const MAX = { name: 200, regNo: 20, phone: 40, email: 200, address: 300, terms: 1000 };

/** Saves the profile; returns what changed, for the action log. */
export async function updateCompany(actor: Actor, input: Record<string, unknown>): Promise<{ field: string; from: string; to: string }[]> {
  if (!can(actor, "company")) throw new UserError("Энэ үйлдлийг хийх эрхгүй байна.");
  const get = (k: keyof typeof MAX) => {
    const t = typeof input[k] === "string" ? input[k].trim() : "";
    if (t.length > MAX[k]) throw new UserError("Бичвэр хэт урт байна.");
    return t || null;
  };
  const days = Number(input.quoteDays);
  const next: Company = { name: get("name") ?? "", regNo: get("regNo"), phone: get("phone"), email: get("email")?.toLowerCase() ?? null, address: get("address"), terms: get("terms"), quoteDays: days };
  if (!next.name) throw new UserError("Компанийн нэрээ бичнэ үү.");
  if (next.regNo && !/^\d{7}$/.test(next.regNo)) throw new UserError("Байгууллагын регистр 7 оронтой тоо байна.");
  if (next.phone && !PHONE.test(next.phone)) throw new UserError("Утасны дугаараа шалгана уу.");
  if (next.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(next.email)) throw new UserError("Имэйл хаяг буруу байна.");
  if (!Number.isInteger(days) || days < 1 || days > 90) throw new UserError("Саналын хугацаа 1–90 хоног байна.");
  const before = await getCompany(actor.companyId);
  const keys = (Object.keys(FIELDS) as (keyof Company)[]).filter((k) => before[k] !== next[k]);
  if (keys.length === 0) return [];
  // Through users.ts: it also forgets the name it remembers for signed-in people.
  if (keys.includes("name")) await renameCompany(actor.companyId, next.name);
  const row = { reg_no: next.regNo, phone: next.phone, email: next.email, address: next.address, quote_days: next.quoteDays, quote_terms: next.terms };
  if (remote()) await rest(`app_companies?id=eq.${q(actor.companyId)}`, { method: "PATCH", body: row, prefer: "return=minimal" });
  else getDb().prepare("UPDATE companies SET reg_no = ?, phone = ?, email = ?, address = ?, quote_days = ?, quote_terms = ? WHERE id = ?").run(...Object.values(row), actor.companyId);
  const say = (v: string | number | null) => (v === null ? "хоосон" : String(v));
  return keys.map((k) => ({ field: FIELDS[k], from: say(before[k]), to: say(next[k]) }));
}
