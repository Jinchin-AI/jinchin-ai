// The company's customers. Each is a user with the client role, so their shipments and login stay one thing;
// what the company notes about them is kept beside it and never shown to them.
import { can } from "../roles";
import { getDb } from "./db";
import type { Actor } from "./decisions-store";
import { newPassword } from "./password";
import { assertStorage, q, remote, rest, RestError } from "./rest";
import { signInvite } from "./token";
import { addUser, joined, listUsers, renameClient, setName, UserError } from "./users";

export type CustomerDetails = { contact: string | null; phone: string | null; regNo: string | null; address: string | null; note: string | null };
export type Customer = CustomerDetails & {
  id: string;
  name: string;
  /** The client company whose workspace they share. */
  clientId: string | null;
  company: string | null;
  email: string;
  active: boolean;
  /** Has chosen a password or logged in, so the account is theirs. */
  joined: boolean;
  createdAt: string;
};

type Row = { user_id: string; company_id: string; contact: string | null; phone: string | null; reg_no: string | null; address: string | null; note: string | null; updated_at: string };
type Repo = { list(companyId: string): Promise<Row[]>; put(r: Row): Promise<void> };

const TAKEN = "Энэ регистрийн дугаартай харилцагч бүртгэлтэй байна.";

const sqlite: Repo = {
  async list(companyId) {
    return getDb().prepare("SELECT * FROM customers WHERE company_id = ?").all(companyId) as unknown as Row[];
  },
  async put(r) {
    try {
      getDb()
        .prepare(
          `INSERT INTO customers (user_id, company_id, contact, phone, reg_no, address, note, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT (user_id) DO UPDATE SET contact = excluded.contact, phone = excluded.phone, reg_no = excluded.reg_no, address = excluded.address, note = excluded.note, updated_at = excluded.updated_at`,
        )
        .run(r.user_id, r.company_id, r.contact, r.phone, r.reg_no, r.address, r.note, r.updated_at);
    } catch (e) {
      if (String(e).includes("UNIQUE")) throw new UserError(TAKEN);
      throw e;
    }
  },
};

const supabase: Repo = {
  async list(companyId) {
    return rest<Row[]>(`app_customers?company_id=eq.${q(companyId)}&select=*`);
  },
  async put(r) {
    try {
      await rest("app_customers?on_conflict=user_id", { method: "POST", body: r, prefer: "resolution=merge-duplicates,return=minimal" });
    } catch (e) {
      if (e instanceof RestError && e.code === "23505") throw new UserError(TAKEN);
      throw e;
    }
  },
};

function repo(): Repo {
  assertStorage();
  return remote() ? supabase : sqlite;
}

function mayManage(actor: Actor): void {
  if (!can(actor.role, "customers")) throw new UserError("Энэ үйлдлийг хийх эрхгүй байна.");
}

/** Newest first; those whose access was closed come last. */
export async function listCustomers(actor: Actor): Promise<Customer[]> {
  mayManage(actor);
  const [users, rows] = await Promise.all([listUsers(actor.companyId), repo().list(actor.companyId)]);
  const of = new Map(rows.map((r) => [r.user_id, r]));
  return users
    .filter((u) => u.role === "client")
    .map((u): Customer => {
      const r = of.get(u.id);
      return { id: u.id, name: u.name, clientId: u.clientId, company: u.clientName, email: u.email, active: u.active, joined: joined(u), createdAt: u.createdAt, contact: r?.contact ?? null, phone: r?.phone ?? null, regNo: r?.reg_no ?? null, address: r?.address ?? null, note: r?.note ?? null };
    })
    .sort((a, b) => Number(b.active) - Number(a.active) || Date.parse(b.createdAt) - Date.parse(a.createdAt));
}

export const getCustomer = async (actor: Actor, id: string): Promise<Customer | null> => (await listCustomers(actor)).find((c) => c.id === id) ?? null;

export const PHONE = /^[+\d][\d\s()\-,/]{5,}$/;
const MAX = { contact: 200, phone: 40, regNo: 20, address: 300, note: 1000 };

function clean(input: Record<string, unknown>): CustomerDetails {
  const get = (k: keyof typeof MAX) => {
    const t = typeof input[k] === "string" ? input[k].trim() : "";
    if (t.length > MAX[k]) throw new UserError("Бичвэр хэт урт байна.");
    return t || null;
  };
  const d = { contact: get("contact"), phone: get("phone"), regNo: get("regNo")?.toUpperCase() ?? null, address: get("address"), note: get("note") };
  if (d.phone && !PHONE.test(d.phone)) throw new UserError("Утасны дугаараа шалгана уу.");
  if (d.regNo && !/^([А-ЯӨҮЁ]{2}\d{8}|\d{7})$/.test(d.regNo)) throw new UserError("Регистр 7 оронтой тоо (байгууллага), эсвэл 2 үсэг 8 тоо (иргэн) байна.");
  return d;
}

/** Checked before anything is saved, so a wrong number never leaves half a customer behind. */
async function free(actor: Actor, regNo: string | null, self?: string): Promise<void> {
  if (regNo && (await repo().list(actor.companyId)).some((r) => r.reg_no === regNo && r.user_id !== self)) throw new UserError(TAKEN);
}

const row = (actor: Actor, id: string, d: CustomerDetails): Row => ({ user_id: id, company_id: actor.companyId, contact: d.contact, phone: d.phone, reg_no: d.regNo, address: d.address, note: d.note, updated_at: new Date().toISOString() });

/** Registers a customer: a client company with its first person, or with `client` one more person at a company there is. `invite`: the token of the link with which they choose their own password. */
export async function addCustomer(actor: Actor, input: Record<string, unknown>): Promise<{ id: string; name: string; invite: string }> {
  mayManage(actor);
  const d = clean(input);
  await free(actor, d.regNo);
  // The role is fixed here: whoever registers customers cannot make a member of staff.
  const u = await addUser(actor.companyId, { name: String(input.name ?? ""), email: String(input.email ?? ""), role: "client", password: newPassword(), ...(input.client ? { clientId: String(input.client) } : { newClient: String(input.name ?? "") }) });
  await repo().put(row(actor, u.id, d));
  return { id: u.id, name: u.name, invite: signInvite(u.id, u.sessionVersion) };
}

async function own(actor: Actor, id: string): Promise<Customer> {
  const c = await getCustomer(actor, id);
  if (!c) throw new UserError("Харилцагч олдсонгүй.");
  return c;
}

export async function updateCustomer(actor: Actor, id: string, input: Record<string, unknown>): Promise<string> {
  const c = await own(actor, id);
  const d = clean(input);
  await free(actor, d.regNo, id);
  const name = String(input.name ?? "").trim();
  if (name !== c.name) {
    // A company registered under its own name has one name, not two.
    if (c.clientId && c.company === c.name) await renameClient(actor.companyId, c.clientId, name);
    await setName(id, name);
  }
  await repo().put(row(actor, id, d));
  return name;
}

/**
 * A new invitation link for someone who has never used one. Once the account is theirs only the admin can make a link
 * (Хэрэглэгчид): it replaces the password, so whoever holds it could enter as them.
 */
export async function inviteCustomer(actor: Actor, id: string): Promise<{ name: string; invite: string }> {
  const c = await own(actor, id);
  if (!c.active) throw new UserError("Энэ харилцагчийн нэвтрэх эрх хаалттай байна.");
  if (c.joined) throw new UserError("Харилцагч бүртгэлээ идэвхжүүлсэн. Нууц үгээ мартсан бол админ шинэ холбоос үүсгэнэ.");
  // Nobody has a password for it yet, so its version is still the first one.
  return { name: c.name, invite: signInvite(id, 1) };
}
