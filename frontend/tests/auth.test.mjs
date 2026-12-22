// Login, roles and the session token. In-memory database. Run: npm test.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

registerHooks({
  resolve: (spec, ctx, next) =>
    next(ctx.parentURL?.includes("/src/") && !ctx.parentURL.includes("/node_modules/") && /^\.\.?\//.test(spec) && !/\.\w+$/.test(spec) ? `${spec}.ts` : spec, ctx),
});
process.env.JINCHIN_DB = ":memory:";
process.env.JINCHIN_SESSION_SECRET = "x".repeat(40);
const users = await import("../src/lib/server/users.ts");
const { hashPassword, verifyPassword, newPassword } = await import("../src/lib/server/password.ts");
const { signToken, readToken, MAX_AGE } = await import("../src/lib/server/token.ts");
const { can, canOpen } = await import("../src/lib/roles.ts");

test("passwords hash with a salt and verify only the right one", async () => {
  const a = await hashPassword("correct horse");
  const b = await hashPassword("correct horse");
  assert.notEqual(a, b);
  assert.ok(await verifyPassword("correct horse", a));
  assert.ok(!(await verifyPassword("wrong horse", a)));
  assert.ok(!(await verifyPassword("x", "garbage")));
  assert.match(newPassword(), /^[a-z2-9]{4}(-[a-z2-9]{4}){3}$/);
});

test("a company starts with an admin; login checks password and access", async () => {
  const admin = await users.createCompany({ company: "Туршилт", name: "Бат", email: " Bat@Demo.Test ", password: "password1" });
  assert.equal(admin.role, "admin");
  assert.equal(admin.email, "bat@demo.test");
  assert.equal((await users.checkLogin("BAT@demo.test", "password1"))?.id, admin.id);
  assert.equal(await users.checkLogin("bat@demo.test", "wrong-pass"), null);
  assert.equal(await users.checkLogin("nobody@demo.test", "password1"), null);

  const b = await users.addUser(admin.companyId, { name: "Сараа", email: "s@demo.test", role: "broker", password: "password2" });
  await assert.rejects(users.addUser(admin.companyId, { name: "X", email: "S@demo.test", role: "sales", password: "password3" }), /аль хэдийн/);
  // A client user needs their client company, which must be this brokerage's.
  await assert.rejects(users.addUser(admin.companyId, { name: "X", email: "c@demo.test", role: "client", password: "password3" }), /компанийг сонгоно/);
  const firm = await users.addClient(admin.companyId, "Импортлогч Z");
  await assert.rejects(users.addClient(admin.companyId, " импортлогч z "), /аль хэдийн/);
  const c = await users.addUser(admin.companyId, { name: "C", email: "c@demo.test", role: "client", password: "password3", clientId: firm.id });
  assert.equal(c.clientName, "Импортлогч Z");
  const next = await users.addClient(admin.companyId, "Импортлогч W");
  await users.setClient(admin.companyId, c.id, next.id);
  const moved = await users.getUser(c.id);
  assert.deepEqual([moved.clientName, moved.sessionVersion], ["Импортлогч W", c.sessionVersion + 1]);
  await assert.rejects(users.setClient(admin.companyId, b.id, firm.id), /Зөвхөн харилцагч/);
  await assert.rejects(users.addUser(admin.companyId, { name: "X", email: "x@demo.test", role: "client", password: "short" }), /8 тэмдэгт/);

  await users.setActive(admin.companyId, b.id, false);
  assert.equal(await users.checkLogin("s@demo.test", "password2"), null);
  await users.setActive(admin.companyId, b.id, true);
  assert.ok(await users.checkLogin("s@demo.test", "password2"));
});

test("changes sign the user out, the last admin stays, other companies are out of reach", async () => {
  const a = await users.createCompany({ company: "A", name: "A", email: "a@a.test", password: "password1" });
  const other = await users.createCompany({ company: "B", name: "B", email: "b@b.test", password: "password1" });
  const u = await users.addUser(a.companyId, { name: "U", email: "u@a.test", role: "sales", password: "password1" });

  const v = (await users.getUser(u.id)).sessionVersion;
  await users.setAccess(a.companyId, u.id, { role: "senior", admin: false });
  assert.equal((await users.getUser(u.id)).role, "senior");
  assert.equal((await users.getUser(u.id)).sessionVersion, v + 1);
  await users.setPassword(a.companyId, u.id, "newpassword");
  assert.equal((await users.getUser(u.id)).sessionVersion, v + 2);

  await assert.rejects(users.setAccess(a.companyId, a.id, { role: "broker", admin: false }), /нэг админ/);
  await assert.rejects(users.setActive(a.companyId, a.id, false), /нэг админ/);
  await assert.rejects(users.setAccess(other.companyId, u.id, { role: "broker", admin: false }), /олдсонгүй/);
  assert.deepEqual((await users.listUsers(a.companyId)).map((x) => x.email).sort(), ["a@a.test", "u@a.test"]);
  // Signing up twice with one email fails cleanly, and leaves no half-made company behind.
  await assert.rejects(users.createCompany({ company: "C", name: "C", email: "a@a.test", password: "password1" }), /аль хэдийн/);
});

test("session tokens: signed, expiring, tamper-proof", () => {
  const t = signToken({ u: "1", c: "c", r: "broker", v: 1 }, 1000);
  assert.deepEqual(readToken(t, 2000), { u: "1", c: "c", r: "broker", v: 1, e: 1000 + MAX_AGE * 1000 });
  assert.equal(readToken(t, 1000 + MAX_AGE * 1000 + 1), null);
  const [body, sig] = t.split(".");
  const forged = Buffer.from(JSON.stringify({ u: "1", c: "c", r: "admin", v: 1, e: 9e15 })).toString("base64url");
  assert.equal(readToken(`${forged}.${sig}`, 2000), null);
  assert.equal(readToken(`${body}.x${sig.slice(1)}`, 2000), null);
  assert.equal(readToken(undefined), null);
  assert.equal(readToken("nonsense"), null);
});

test("roles open only their pages", () => {
  assert.ok(canOpen("client", "/invoice"));
  assert.ok(canOpen("client", "/history") && !canOpen("client", "/queue") && !canOpen("client", "/users"));
  assert.ok(canOpen("broker", "/queue") && !canOpen("broker", "/users"));
  assert.ok(canOpen("sales", "/history") && !canOpen("sales", "/queue"));
  assert.ok(canOpen("senior", "/queue") && !canOpen("senior", "/users"));
  assert.ok(canOpen("admin", "/users"));
  assert.ok(canOpen("sales", "/quote") && canOpen("broker", "/quote") && !canOpen("client", "/quote"));
  assert.ok(can("broker", "approve") && !can("sales", "approve") && !can("client", "approve"));
});
