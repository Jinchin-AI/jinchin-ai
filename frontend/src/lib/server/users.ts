// Companies and their users. Pure data access: callers check who is asking (see auth.ts).
// The rules live here once; the rows live in Supabase on the live site, or in the local SQLite file.
import { randomUUID } from "node:crypto";
import { isRole, isWorkRole, type Role, type WorkRole } from "../roles";
import { getDb } from "./db";
import { hashPassword, MIN_PASSWORD, verifyPassword } from "./password";
import { assertStorage, q, remote, rest, RestError } from "./rest";

export type User = {
  id: string;
  companyId: string;
  companyName: string;
  email: string;
  name: string;
  /** The professional work; "admin" for an administrator who has none. */
  role: Role;
  /** Runs the company: people, settings, the action log. */
  admin: boolean;
  /** A client user's company, whose workspace they share; null for the brokerage's own staff. */
  clientId: string | null;
  clientName: string | null;
  active: boolean;
  sessionVersion: number;
  createdAt: string;
  lastLoginAt: string | null;
};

export class UserError extends Error {}

/** A client company the brokerage serves: one workspace. */
export type Client = { id: string; name: string };

/** A client company and its person, as staff read them; often a company has one login with its own name. */
export const clientLabel = (company: string | null | undefined, person: string | null | undefined): string | null => (company && person && company !== person ? `${company} · ${person}` : company || person || null);

type NewUser = { id: string; companyId: string; email: string; name: string; hash: string; access: Access; clientId: string | null };
/** In the tables an administrator has role 'admin', and in work_role the professional work they do besides, if any. */
type Access = { role: Role; work_role: WorkRole | null };
type Change = { access?: Access; active?: boolean; hash?: string; name?: string; clientId?: string | null };

/** Has been signed in, so the account is theirs. Not the session version: a new link or another role raises that too. */
export const joined = (u: Pick<User, "lastLoginAt">) => !!u.lastLoginAt;

/** Where the rows are kept. Each change to role, access or password raises session_version. */
type Repo = {
  /** `version`: the session version the caller already knows of; an older remembered user is read again. */
  byId(id: string, version?: number): Promise<User | null>;
  byEmail(email: string): Promise<{ user: User; hash: string } | null>;
  list(companyId: string): Promise<User[]>;
  touch(id: string): Promise<void>;
  createCompany(companyId: string, company: string, first: NewUser): Promise<void>;
  insert(u: NewUser): Promise<void>;
  activeAdmins(companyId: string): Promise<number>;
  /** False when `version` is given and the person changed since. Never leaves a company without an active administrator. */
  update(id: string, change: Change, version?: number): Promise<boolean>;
  renameCompany(companyId: string, name: string): Promise<void>;
  clients(companyId: string): Promise<Client[]>;
  addClient(companyId: string, c: Client): Promise<void>;
  renameClient(id: string, name: string): Promise<void>;
};

const LAST_ADMIN = "Компанид нэвтрэх эрхтэй дор хаяж нэг админ үлдэнэ.";
const DUPLICATE = "Энэ имэйлээр бүртгэл аль хэдийн байна.";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function toUser(r: Record<string, unknown>, companyName: unknown, clientName: unknown = null): User {
  const role = isRole(r.role) ? r.role : "client";
  const admin = role === "admin";
  return {
    id: String(r.id),
    companyId: String(r.company_id),
    companyName: String(companyName ?? ""),
    email: String(r.email),
    name: String(r.name),
    role: admin && isWorkRole(r.work_role) ? r.work_role : role,
    admin,
    clientId: r.client_id == null ? null : String(r.client_id),
    clientName: clientName == null ? null : String(clientName),
    active: r.active === true || Number(r.active) === 1,
    sessionVersion: Number(r.session_version),
    createdAt: String(r.created_at),
    lastLoginAt: r.last_login_at == null ? null : String(r.last_login_at),
  };
}

const SQL = `SELECT u.*, c.name AS company_name, cl.name AS client_name FROM users u JOIN companies c ON c.id = u.company_id
  LEFT JOIN clients cl ON cl.id = u.client_id`;

/** Synchronous, so a transaction around it never yields to another request on the shared connection. */
function insertRow(u: NewUser): void {
  try {
    getDb()
      .prepare("INSERT INTO users (id, company_id, email, name, role, work_role, password_hash, client_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .run(u.id, u.companyId, u.email, u.name, u.access.role, u.access.work_role, u.hash, u.clientId, new Date().toISOString());
  } catch (e) {
    if (String(e).includes("UNIQUE")) throw new UserError(DUPLICATE);
    throw e;
  }
}

const sqlite: Repo = {
  async byId(id) {
    const r = getDb().prepare(`${SQL} WHERE u.id = ?`).get(id);
    return r ? toUser(r, r.company_name, r.client_name) : null;
  },
  async byEmail(email) {
    const r = getDb().prepare(`${SQL} WHERE u.email = ?`).get(email);
    return r ? { user: toUser(r, r.company_name, r.client_name), hash: String(r.password_hash) } : null;
  },
  async list(companyId) {
    return getDb()
      .prepare(`${SQL} WHERE u.company_id = ? ORDER BY u.active DESC, u.created_at`)
      .all(companyId)
      .map((r) => toUser(r, r.company_name, r.client_name));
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
  async update(id, c, version) {
    const db = getDb();
    // One statement checks and changes, so two administrators removing each other cannot both succeed.
    const guarded = (set: string, args: (string | number | null)[], leaves: boolean) => {
      const other = "EXISTS (SELECT 1 FROM users o WHERE o.company_id = users.company_id AND o.role = 'admin' AND o.active = 1 AND o.id <> users.id)";
      const r = db
        .prepare(`UPDATE users SET ${set}, session_version = session_version + 1 WHERE id = ? AND (? IS NULL OR session_version = ?) ${leaves ? `AND (role <> 'admin' OR active = 0 OR ${other})` : ""}`)
        .run(...args, id, version ?? null, version ?? null);
      if (Number(r.changes) > 0) return true;
      const now = db.prepare("SELECT session_version AS v FROM users WHERE id = ?").get(id);
      if (version !== undefined && Number(now?.v) !== version) return false;
      throw new UserError(LAST_ADMIN);
    };
    if (c.access && !guarded("role = ?, work_role = ?", [c.access.role, c.access.work_role], c.access.role !== "admin")) return false;
    if (c.active !== undefined && !guarded("active = ?", [c.active ? 1 : 0], !c.active)) return false;
    if (c.clientId !== undefined && !guarded("client_id = ?", [c.clientId], false)) return false;
    if (c.hash !== undefined) db.prepare("UPDATE users SET password_hash = ?, session_version = session_version + 1 WHERE id = ?").run(c.hash, id);
    if (c.name !== undefined) db.prepare("UPDATE users SET name = ? WHERE id = ?").run(c.name, id);
    return true;
  },
  async renameCompany(companyId, name) {
    getDb().prepare("UPDATE companies SET name = ? WHERE id = ?").run(name, companyId);
  },
  async clients(companyId) {
    return getDb()
      .prepare("SELECT id, name FROM clients WHERE company_id = ? ORDER BY name")
      .all(companyId)
      .map((r) => ({ id: String(r.id), name: String(r.name) }));
  },
  async addClient(companyId, c) {
    getDb().prepare("INSERT INTO clients (id, company_id, name, created_at) VALUES (?, ?, ?, ?)").run(c.id, companyId, c.name, new Date().toISOString());
  },
  async renameClient(id, name) {
    getDb().prepare("UPDATE clients SET name = ? WHERE id = ?").run(name, id);
  },
};

// Every page asks who is signed in; a short memory spares a round trip to Supabase on each one.
const seen = new Map<string, { user: User | null; at: number }>();
const FRESH_MS = 10_000;

const REST_USER = "select=*,company:app_companies(name),client:app_clients(name)";
const fromRest = (r: Record<string, unknown>) => toUser(r, (r.company as { name?: string } | null)?.name, (r.client as { name?: string } | null)?.name);

const supabase: Repo = {
  async byId(id, version = 0) {
    if (!UUID.test(id)) return null;
    const hit = seen.get(id);
    if (hit && Date.now() - hit.at < FRESH_MS && (hit.user?.sessionVersion ?? 0) >= version) return hit.user;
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
        body: { id: u.id, company_id: u.companyId, email: u.email, name: u.name, ...u.access, password_hash: u.hash, client_id: u.clientId },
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
  async update(id, c, version) {
    // The database raises session_version itself (trigger app_users_bump) and keeps the last administrator (app_users_keep_admin).
    const body: Record<string, unknown> = {};
    if (c.access) Object.assign(body, c.access);
    if (c.active !== undefined) body.active = c.active;
    if (c.hash !== undefined) body.password_hash = c.hash;
    if (c.name !== undefined) body.name = c.name;
    if (c.clientId !== undefined) body.client_id = c.clientId;
    seen.delete(id);
    try {
      const rows = await rest<unknown[]>(`app_users?id=eq.${q(id)}${version === undefined ? "" : `&session_version=eq.${version}`}&select=id`, { method: "PATCH", body, prefer: "return=representation" });
      return rows.length > 0;
    } catch (e) {
      if (e instanceof RestError && e.message.includes("last_admin")) throw new UserError(LAST_ADMIN);
      throw e;
    } finally {
      seen.delete(id);
    }
  },
  async renameCompany(companyId, name) {
    await rest(`app_companies?id=eq.${q(companyId)}`, { method: "PATCH", body: { name }, prefer: "return=minimal" });
    seen.clear();
  },
  async clients(companyId) {
    return rest<Client[]>(`app_clients?company_id=eq.${q(companyId)}&select=id,name&order=name.asc`);
  },
  async addClient(companyId, c) {
    await rest("app_clients", { method: "POST", body: { id: c.id, company_id: companyId, name: c.name }, prefer: "return=minimal" });
  },
  async renameClient(id, name) {
    await rest(`app_clients?id=eq.${q(id)}`, { method: "PATCH", body: { name }, prefer: "return=minimal" });
    seen.clear();
  },
};

function repo(): Repo {
  assertStorage();
  return remote() ? supabase : sqlite;
}

export const normalEmail = (e: string) => e.trim().toLowerCase();
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function checkInput(email: string, name: string, password?: string) {
  if (!EMAIL.test(normalEmail(email))) throw new UserError("Имэйл хаяг буруу байна.");
  if (!name.trim()) throw new UserError("Нэрээ бичнэ үү.");
  if (password !== undefined && password.length < MIN_PASSWORD) {
    throw new UserError(`Нууц үг дор хаяж ${MIN_PASSWORD} тэмдэгттэй байна.`);
  }
}

export function getUser(id: string, version?: number): Promise<User | null> {
  return repo().byId(id, version);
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

const accessOf = (role: Role, admin: boolean): Access => ({ role: admin ? "admin" : role, work_role: admin && isWorkRole(role) ? role : null });

const newUser = (companyId: string, email: string, name: string, access: Access, hash: string, clientId: string | null = null): NewUser => ({
  id: randomUUID(),
  companyId,
  email: normalEmail(email),
  name: name.trim(),
  access,
  hash,
  clientId,
});

export function listClients(companyId: string): Promise<Client[]> {
  return repo().clients(companyId);
}

/** A client company's name that no other one of the brokerage has. */
async function freeClientName(companyId: string, name: string, self?: string): Promise<string> {
  const clean = name.trim();
  if (!clean || clean.length > 200) throw new UserError("Харилцагч компанийн нэрээ бичнэ үү.");
  const taken = (await listClients(companyId)).some((c) => c.id !== self && c.name.toLowerCase() === clean.toLowerCase());
  if (taken) throw new UserError("Ийм нэртэй харилцагч компани аль хэдийн байна.");
  return clean;
}

/** A new client company, that is a new workspace. Names are unique within the brokerage. */
export async function addClient(companyId: string, name: string): Promise<Client> {
  const c = { id: randomUUID(), name: await freeClientName(companyId, name) };
  await repo().addClient(companyId, c);
  return c;
}

export async function renameClient(companyId: string, clientId: string, name: string): Promise<void> {
  await ownClient(companyId, clientId);
  await repo().renameClient(clientId, await freeClientName(companyId, name, clientId));
}

/** A client company of this brokerage, or an error: every workspace reference is checked against the list. */
async function ownClient(companyId: string, clientId: string | null | undefined): Promise<string> {
  if (!clientId || !(await listClients(companyId)).some((c) => c.id === clientId)) throw new UserError("Харилцагч компанийг сонгоно уу.");
  return clientId;
}

/** A new company with its first user as admin. */
export async function createCompany(input: { company: string; name: string; email: string; password: string }): Promise<User> {
  if (!input.company.trim()) throw new UserError("Компанийн нэрээ бичнэ үү.");
  checkInput(input.email, input.name, input.password);
  const first = newUser(randomUUID(), input.email, input.name, accessOf("admin", true), await hashPassword(input.password));
  await repo().createCompany(first.companyId, input.company.trim(), first);
  return (await getUser(first.id))!;
}

export async function addUser(companyId: string, input: { name: string; email: string; role: Role; admin?: boolean; password: string; clientId?: string | null; /** Instead of clientId: a client company that is not there yet. */ newClient?: string }): Promise<User> {
  checkInput(input.email, input.name, input.password);
  // A client user always belongs to one client company; staff never do.
  let clientId: string | null = null;
  if (input.role === "client" && input.newClient !== undefined) {
    // First everything that can be refused, so no company is left behind without its person.
    if (await repo().byEmail(normalEmail(input.email))) throw new UserError(DUPLICATE);
    clientId = (await addClient(companyId, input.newClient)).id;
  } else if (input.role === "client") clientId = await ownClient(companyId, input.clientId);
  const u = newUser(companyId, input.email, input.name, accessOf(input.role, input.admin === true || input.role === "admin"), await hashPassword(input.password), clientId);
  await repo().insert(u);
  return (await getUser(u.id))!;
}

async function sameCompany(companyId: string, userId: string): Promise<User> {
  const u = await getUser(userId);
  if (!u || u.companyId !== companyId) throw new UserError("Хэрэглэгч олдсонгүй.");
  return u;
}

// Role, access and password changes bump session_version, which signs the user out everywhere.

const CHANGED = "Энэ хүний эрхийг яг одоо өөр хүн өөрчилсөн байна. Хуудсаа шинэчилнэ үү.";

/** `version`: the session version the person was seen with, so a change made meanwhile is not overwritten. */
export async function setAccess(companyId: string, userId: string, to: { role: Role; admin: boolean }, version?: number): Promise<void> {
  const u = await sameCompany(companyId, userId);
  if (to.role === "client" ? to.admin : to.role === "admin" && !to.admin) throw new UserError("Эрх буруу байна.");
  if ((u.role === "client") !== (to.role === "client")) throw new UserError("Харилцагчийг ажилтан, ажилтныг харилцагч болгохгүй. Шинэ бүртгэл үүсгэнэ үү.");
  if (u.role === to.role && u.admin === to.admin) return;
  if (u.admin && !to.admin && u.active && (await repo().activeAdmins(companyId)) <= 1) throw new UserError(LAST_ADMIN);
  if (!(await repo().update(userId, { access: accessOf(to.role, to.admin) }, version))) throw new UserError(CHANGED);
}

/** Moves a client user to another client company's workspace. What was sent stays with the company it was sent for. */
export async function setClient(companyId: string, userId: string, clientId: string, version?: number): Promise<void> {
  const u = await sameCompany(companyId, userId);
  if (u.role !== "client") throw new UserError("Зөвхөн харилцагчийг харилцагч компанид оноож болно.");
  if (u.clientId === clientId) return;
  if (!(await repo().update(userId, { clientId: await ownClient(companyId, clientId) }, version))) throw new UserError(CHANGED);
}

export async function setActive(companyId: string, userId: string, active: boolean, version?: number): Promise<void> {
  const u = await sameCompany(companyId, userId);
  if (u.active === active) return;
  if (!active && u.admin && (await repo().activeAdmins(companyId)) <= 1) throw new UserError(LAST_ADMIN);
  if (!(await repo().update(userId, { active }, version))) throw new UserError(CHANGED);
}

/** Someone came in without the login form: by the link they were invited with. */
export const recordLogin = (userId: string): Promise<void> => repo().touch(userId);

export async function setPassword(companyId: string, userId: string, password: string): Promise<void> {
  await sameCompany(companyId, userId);
  if (password.length < MIN_PASSWORD) throw new UserError(`Нууц үг дор хаяж ${MIN_PASSWORD} тэмдэгттэй байна.`);
  await repo().update(userId, { hash: await hashPassword(password) });
}

/** The person's own new password. The current one is asked for, so an open screen is not enough to take the account. */
export async function changeOwnPassword(userId: string, current: string, next: string): Promise<User> {
  const u = await getUser(userId);
  const found = u && (await repo().byEmail(u.email));
  if (!found || !(await verifyPassword(current, found.hash))) throw new UserError("Одоогийн нууц үг буруу байна.");
  await setPassword(found.user.companyId, userId, next);
  return (await getUser(userId))!;
}

const LONGEST_NAME = 200;

export async function setName(userId: string, name: string): Promise<void> {
  const n = name.trim();
  if (!n || n.length > LONGEST_NAME) throw new UserError("Нэрээ бичнэ үү.");
  await repo().update(userId, { name: n });
}

export async function renameCompany(companyId: string, name: string): Promise<void> {
  const n = name.trim();
  if (!n || n.length > LONGEST_NAME) throw new UserError("Компанийн нэрээ бичнэ үү.");
  await repo().renameCompany(companyId, n);
}
