// Companies and their users. Pure data access: callers check who is asking (see auth.ts).
import { randomUUID } from "node:crypto";
import { isRole, type Role } from "../roles";
import { getDb } from "./db";
import { hashPassword, MIN_PASSWORD, verifyPassword } from "./password";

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

const SELECT = `SELECT u.*, c.name AS company_name FROM users u JOIN companies c ON c.id = u.company_id`;

function toUser(r: Record<string, unknown>): User {
  const role = isRole(r.role) ? r.role : "client";
  return {
    id: String(r.id),
    companyId: String(r.company_id),
    companyName: String(r.company_name),
    email: String(r.email),
    name: String(r.name),
    role,
    active: Number(r.active) === 1,
    sessionVersion: Number(r.session_version),
    createdAt: String(r.created_at),
    lastLoginAt: r.last_login_at == null ? null : String(r.last_login_at),
  };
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

export function getUser(id: string): User | null {
  const r = getDb().prepare(`${SELECT} WHERE u.id = ?`).get(id);
  return r ? toUser(r) : null;
}

export function listUsers(companyId: string): User[] {
  return getDb()
    .prepare(`${SELECT} WHERE u.company_id = ? ORDER BY u.active DESC, u.created_at`)
    .all(companyId)
    .map(toUser);
}

/** The user for these credentials, or null. Same answer for a wrong email and a wrong password. */
export async function checkLogin(email: string, password: string): Promise<User | null> {
  const r = getDb().prepare(`${SELECT} WHERE u.email = ?`).get(normalEmail(email));
  if (!r) {
    // Spend the same time as a real check, so timing does not tell which emails exist.
    await verifyPassword(password, DUMMY_HASH);
    return null;
  }
  if (!(await verifyPassword(password, String(r.password_hash)))) return null;
  const user = toUser(r);
  if (!user.active) return null;
  getDb().prepare("UPDATE users SET last_login_at = ? WHERE id = ?").run(new Date().toISOString(), user.id);
  return user;
}
const DUMMY_HASH = "scrypt$16384$8$1$AAAAAAAAAAAAAAAAAAAAAA$" + "A".repeat(86);

function insertUser(companyId: string, email: string, name: string, role: Role, hash: string): string {
  const id = randomUUID();
  try {
    getDb()
      .prepare(
        "INSERT INTO users (id, company_id, email, name, role, password_hash, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
      )
      .run(id, companyId, normalEmail(email), name.trim(), role, hash, new Date().toISOString());
  } catch (e) {
    if (String(e).includes("UNIQUE")) throw new UserError("Энэ и-мэйлээр бүртгэл аль хэдийн байна.");
    throw e;
  }
  return id;
}

/** A new company with its first user as admin. */
export async function createCompany(input: { company: string; name: string; email: string; password: string }): Promise<User> {
  if (!input.company.trim()) throw new UserError("Компанийн нэрээ бичнэ үү.");
  checkInput(input.email, input.name, input.password);
  const hash = await hashPassword(input.password);
  const db = getDb();
  const companyId = randomUUID();
  db.exec("BEGIN");
  try {
    db.prepare("INSERT INTO companies (id, name, created_at) VALUES (?, ?, ?)").run(
      companyId,
      input.company.trim(),
      new Date().toISOString(),
    );
    const id = insertUser(companyId, input.email, input.name, "admin", hash);
    db.exec("COMMIT");
    return getUser(id)!;
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

export async function addUser(companyId: string, input: { name: string; email: string; role: Role; password: string }): Promise<User> {
  checkInput(input.email, input.name, input.password);
  return getUser(insertUser(companyId, input.email, input.name, input.role, await hashPassword(input.password)))!;
}

/** Admins left who can still sign in; a company must keep at least one. */
function activeAdmins(companyId: string): number {
  const r = getDb().prepare("SELECT COUNT(*) AS n FROM users WHERE company_id = ? AND role = 'admin' AND active = 1").get(companyId);
  return Number(r?.n ?? 0);
}

function sameCompany(companyId: string, userId: string): User {
  const u = getUser(userId);
  if (!u || u.companyId !== companyId) throw new UserError("Хэрэглэгч олдсонгүй.");
  return u;
}

// Role, access and password changes bump session_version, which signs the user out everywhere.

export function setRole(companyId: string, userId: string, role: Role): void {
  const u = sameCompany(companyId, userId);
  if (u.role === "admin" && role !== "admin" && u.active && activeAdmins(companyId) <= 1) {
    throw new UserError("Компанид дор хаяж нэг админ үлдэнэ.");
  }
  getDb().prepare("UPDATE users SET role = ?, session_version = session_version + 1 WHERE id = ?").run(role, userId);
}

export function setActive(companyId: string, userId: string, active: boolean): void {
  const u = sameCompany(companyId, userId);
  if (!active && u.role === "admin" && u.active && activeAdmins(companyId) <= 1) {
    throw new UserError("Компанид дор хаяж нэг админ үлдэнэ.");
  }
  getDb()
    .prepare("UPDATE users SET active = ?, session_version = session_version + 1 WHERE id = ?")
    .run(active ? 1 : 0, userId);
}

export async function setPassword(companyId: string, userId: string, password: string): Promise<void> {
  sameCompany(companyId, userId);
  if (password.length < MIN_PASSWORD) throw new UserError(`Нууц үг дор хаяж ${MIN_PASSWORD} тэмдэгттэй байна.`);
  getDb()
    .prepare("UPDATE users SET password_hash = ?, session_version = session_version + 1 WHERE id = ?")
    .run(await hashPassword(password), userId);
}
