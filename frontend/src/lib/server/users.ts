// Companies and their users. Pure data access: callers check who is asking (see auth.ts).
// The rules live here once; the rows live in Supabase on the live site, or in the local SQLite file.
import { randomUUID } from "node:crypto";
import { isRole, type Role } from "../roles";
import { getDb } from "./db";
import { hashPassword, MIN_PASSWORD, verifyPassword } from "./password";
import { assertStorage, q, remote, rest, RestError } from "./rest";

export type User = {
  id: string;
  companyId: string;
  companyName: string;
  email: string;
  name: string;
  role: Role;
  active: boolean;
  sessionVersion: number;
  createdAt: string;
  lastLoginAt: string | null;
};

export class UserError extends Error {}

type NewUser = { id: string; companyId: string; email: string; name: string; role: Role; hash: string };
type Change = { role?: Role; active?: boolean; hash?: string };

/** Where the rows are kept. Each change to role, access or password raises session_version. */
type Repo = {
  byId(id: string): Promise<User | null>;
  byEmail(email: string): Promise<{ user: User; hash: string } | null>;
  list(companyId: string): Promise<User[]>;
  touch(id: string): Promise<void>;
  createCompany(companyId: string, company: string, first: NewUser): Promise<void>;
  insert(u: NewUser): Promise<void>;
  activeAdmins(companyId: string): Promise<number>;
  update(id: string, change: Change): Promise<void>;
};

const DUPLICATE = "Энэ и-мэйлээр бүртгэл аль хэдийн байна.";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function toUser(r: Record<string, unknown>, companyName: unknown): User {
  return {
    id: String(r.id),
    companyId: String(r.company_id),
    companyName: String(companyName ?? ""),
    email: String(r.email),
    name: String(r.name),
    role: isRole(r.role) ? r.role : "client",
    active: r.active === true || Number(r.active) === 1,
    sessionVersion: Number(r.session_version),
    createdAt: String(r.created_at),
    lastLoginAt: r.last_login_at == null ? null : String(r.last_login_at),
  };
}

const SQL = `SELECT u.*, c.name AS company_name FROM users u JOIN companies c ON c.id = u.company_id`;

/** Synchronous, so a transaction around it never yields to another request on the shared connection. */
function insertRow(u: NewUser): void {
  try {
    getDb()
      .prepare("INSERT INTO users (id, company_id, email, name, role, password_hash, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .run(u.id, u.companyId, u.email, u.name, u.role, u.hash, new Date().toISOString());
  } catch (e) {
    if (String(e).includes("UNIQUE")) throw new UserError(DUPLICATE);
    throw e;
  }
}

const sqlite: Repo = {
  async byId(id) {
    const r = getDb().prepare(`${SQL} WHERE u.id = ?`).get(id);
    return r ? toUser(r, r.company_name) : null;
  },
  async byEmail(email) {
    const r = getDb().prepare(`${SQL} WHERE u.email = ?`).get(email);
    return r ? { user: toUser(r, r.company_name), hash: String(r.password_hash) } : null;
  },
  async list(companyId) {
    return getDb()
      .prepare(`${SQL} WHERE u.company_id = ? ORDER BY u.active DESC, u.created_at`)
      .all(companyId)
      .map((r) => toUser(r, r.company_name));
  },
  async touch(id) {
    getDb().prepare("UPDATE users SET last_login_at = ? WHERE id = ?").run(new Date().toISOString(), id);
  },
  async createCompany(companyId, company, first) {
    const db = getDb();
    db.exec("BEGIN");
    try {
      db.prepare("INSERT INTO companies (id, name, created_at) VALUES (?, ?, ?)").run(companyId, company, new Date().toISOString());
      insertRow(first);
      db.exec("COMMIT");
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  },
  async insert(u) {
    insertRow(u);
  },
  async activeAdmins(companyId) {
    const r = getDb().prepare("SELECT COUNT(*) AS n FROM users WHERE company_id = ? AND role = 'admin' AND active = 1").get(companyId);
    return Number(r?.n ?? 0);
  },
  async update(id, c) {
    const db = getDb();
    if (c.role !== undefined) db.prepare("UPDATE users SET role = ?, session_version = session_version + 1 WHERE id = ?").run(c.role, id);
    if (c.active !== undefined) db.prepare("UPDATE users SET active = ?, session_version = session_version + 1 WHERE id = ?").run(c.active ? 1 : 0, id);
    if (c.hash !== undefined) db.prepare("UPDATE users SET password_hash = ?, session_version = session_version + 1 WHERE id = ?").run(c.hash, id);
  },
};

// Every page asks who is signed in; a short memory spares a round trip to Supabase on each one.
const seen = new Map<string, { user: User | null; at: number }>();
const FRESH_MS = 10_000;

const REST_USER = "select=*,company:app_companies(name)";
const fromRest = (r: Record<string, unknown>) => toUser(r, (r.company as { name?: string } | null)?.name);

const supabase: Repo = {
  async byId(id) {
    if (!UUID.test(id)) return null;
    const hit = seen.get(id);
    if (hit && Date.now() - hit.at < FRESH_MS) return hit.user;
    const [r] = await rest<Record<string, unknown>[]>(`app_users?id=eq.${q(id)}&${REST_USER}`);
    const user = r ? fromRest(r) : null;
    seen.set(id, { user, at: Date.now() });
    return user;
  },
  async byEmail(email) {
    const [r] = await rest<Record<string, unknown>[]>(`app_users?email=eq.${q(email)}&${REST_USER}`);
    return r ? { user: fromRest(r), hash: String(r.password_hash) } : null;
  },
  async list(companyId) {
    const rows = await rest<Record<string, unknown>[]>(`app_users?company_id=eq.${q(companyId)}&${REST_USER}&order=active.desc,created_at.asc`);
    return rows.map(fromRest);
  },
  async touch(id) {
    await rest(`app_users?id=eq.${q(id)}`, { method: "PATCH", body: { last_login_at: new Date().toISOString() }, prefer: "return=minimal" });
  },
  async createCompany(companyId, company, first) {
    try {
      await rest("rpc/app_create_company", {
        method: "POST",
        body: { p_company_id: companyId, p_company: company, p_user_id: first.id, p_email: first.email, p_name: first.name, p_hash: first.hash },
      });
    } catch (e) {
      if (e instanceof RestError && e.code === "23505") throw new UserError(DUPLICATE);
      throw e;
    }
  },
  async insert(u) {
    try {
      await rest("app_users", {
        method: "POST",
        body: { id: u.id, company_id: u.companyId, email: u.email, name: u.name, role: u.role, password_hash: u.hash },
        prefer: "return=minimal",
      });
    } catch (e) {
      if (e instanceof RestError && e.code === "23505") throw new UserError(DUPLICATE);
      throw e;
    }
  },
  async activeAdmins(companyId) {
    const rows = await rest<unknown[]>(`app_users?company_id=eq.${q(companyId)}&role=eq.admin&active=is.true&select=id`);
    return rows.length;
  },
  async update(id, c) {
    // The database raises session_version itself (trigger app_users_bump).
    const body: Record<string, unknown> = {};
    if (c.role !== undefined) body.role = c.role;
    if (c.active !== undefined) body.active = c.active;
    if (c.hash !== undefined) body.password_hash = c.hash;
    seen.delete(id);
    await rest(`app_users?id=eq.${q(id)}`, { method: "PATCH", body, prefer: "return=minimal" });
    seen.delete(id);
  },
};

function repo(): Repo {
  assertStorage();
  return remote() ? supabase : sqlite;
}

export const normalEmail = (e: string) => e.trim().toLowerCase();
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function checkInput(email: string, name: string, password?: string) {
  if (!EMAIL.test(normalEmail(email))) throw new UserError("И-мэйл хаяг буруу байна.");
  if (!name.trim()) throw new UserError("Нэрээ бичнэ үү.");
  if (password !== undefined && password.length < MIN_PASSWORD) {
    throw new UserError(`Нууц үг дор хаяж ${MIN_PASSWORD} тэмдэгттэй байна.`);
  }
}

export function getUser(id: string): Promise<User | null> {
  return repo().byId(id);
}

/** An active account by email, for the one-click demo login (no password: see app/login/actions.ts). */
export async function findActiveUser(email: string): Promise<User | null> {
  const found = await repo().byEmail(normalEmail(email));
  return found?.user.active ? found.user : null;
}

export function listUsers(companyId: string): Promise<User[]> {
  return repo().list(companyId);
}

/** The user for these credentials, or null. Same answer for a wrong email and a wrong password. */
export async function checkLogin(email: string, password: string): Promise<User | null> {
  const found = await repo().byEmail(normalEmail(email));
  if (!found) {
    // Spend the same time as a real check, so timing does not tell which emails exist.
    await verifyPassword(password, DUMMY_HASH);
    return null;
  }
  if (!(await verifyPassword(password, found.hash))) return null;
  if (!found.user.active) return null;
  await repo().touch(found.user.id);
  return found.user;
}
const DUMMY_HASH = "scrypt$16384$8$1$AAAAAAAAAAAAAAAAAAAAAA$" + "A".repeat(86);

const newUser = (companyId: string, email: string, name: string, role: Role, hash: string): NewUser => ({
  id: randomUUID(),
  companyId,
  email: normalEmail(email),
  name: name.trim(),
  role,
  hash,
});

/** A new company with its first user as admin. */
export async function createCompany(input: { company: string; name: string; email: string; password: string }): Promise<User> {
  if (!input.company.trim()) throw new UserError("Компанийн нэрээ бичнэ үү.");
  checkInput(input.email, input.name, input.password);
  const first = newUser(randomUUID(), input.email, input.name, "admin", await hashPassword(input.password));
  await repo().createCompany(first.companyId, input.company.trim(), first);
  return (await getUser(first.id))!;
}

export async function addUser(companyId: string, input: { name: string; email: string; role: Role; password: string }): Promise<User> {
  checkInput(input.email, input.name, input.password);
  const u = newUser(companyId, input.email, input.name, input.role, await hashPassword(input.password));
  await repo().insert(u);
  return (await getUser(u.id))!;
}

async function sameCompany(companyId: string, userId: string): Promise<User> {
  const u = await getUser(userId);
  if (!u || u.companyId !== companyId) throw new UserError("Хэрэглэгч олдсонгүй.");
  return u;
}

// Role, access and password changes bump session_version, which signs the user out everywhere.

export async function setRole(companyId: string, userId: string, role: Role): Promise<void> {
  const u = await sameCompany(companyId, userId);
  if (u.role === "admin" && role !== "admin" && u.active && (await repo().activeAdmins(companyId)) <= 1) {
    throw new UserError("Компанид дор хаяж нэг админ үлдэнэ.");
  }
  await repo().update(userId, { role });
}

export async function setActive(companyId: string, userId: string, active: boolean): Promise<void> {
  const u = await sameCompany(companyId, userId);
  if (!active && u.role === "admin" && u.active && (await repo().activeAdmins(companyId)) <= 1) {
    throw new UserError("Компанид дор хаяж нэг админ үлдэнэ.");
  }
  await repo().update(userId, { active });
}

export async function setPassword(companyId: string, userId: string, password: string): Promise<void> {
  await sameCompany(companyId, userId);
  if (password.length < MIN_PASSWORD) throw new UserError(`Нууц үг дор хаяж ${MIN_PASSWORD} тэмдэгттэй байна.`);
  await repo().update(userId, { hash: await hashPassword(password) });
}
