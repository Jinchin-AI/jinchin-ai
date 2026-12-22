// Shipments, their messages, the action log and invitation links: who may see and do what. In-memory database.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { registerHooks } from "node:module";
import { before, test } from "node:test";

registerHooks({
  resolve: (spec, ctx, next) =>
    next(ctx.parentURL?.includes("/src/") && !ctx.parentURL.includes("/node_modules/") && /^\.\.?\//.test(spec) && !/\.\w+$/.test(spec) ? `${spec}.ts` : spec, ctx),
});
process.env.JINCHIN_DB = ":memory:";
process.env.JINCHIN_SESSION_SECRET = "x".repeat(40);
const users = await import("../src/lib/server/users.ts");
const ships = await import("../src/lib/server/shipments-store.ts");
const { saveRows, resolveRow, recentFacts } = await import("../src/lib/server/decisions-store.ts");
const { dashboardData } = await import("../src/lib/server/dashboard-data.ts");
const { audit, listAudit } = await import("../src/lib/server/audit.ts");
const { invited } = await import("../src/lib/server/invite.ts");
const { signInvite, readInvite, readToken, signToken } = await import("../src/lib/server/token.ts");
const { disagreementPairs } = await import("../src/lib/stats.ts");

const A = {};
const B = {};
before(async () => {
  A.admin = await users.createCompany({ company: "A", name: "Админ", email: "admin@a.test", password: "password1" });
  for (const [key, role] of [["senior", "senior"], ["broker", "broker"], ["sales", "sales"], ["client", "client"], ["client2", "client"]]) {
    A[key] = await users.addUser(A.admin.companyId, { name: key, email: `${key}@a.test`, role, password: "password1", ...(role === "client" && { newClient: key }) });
  }
  B.admin = await users.createCompany({ company: "B", name: "B", email: "admin@b.test", password: "password1" });
  // An outsider with every professional right: what stops them is the company, not the role.
  await users.setAccess(B.admin.companyId, B.admin.id, { role: "senior", admin: true });
  B.admin = await users.getUser(B.admin.id);
});

const denied = (status) => (e) => e.status === status;
const line = (over = {}) => ({ decision: null, description: "Cotton T-shirt", code: "610910", nat: "61091000", open: false, ...over });
async function ship(actor, lines = [line()]) {
  const id = randomUUID();
  await ships.putShipment(actor, { id, name: "invoice.xlsx", lines });
  return id;
}
const ids = async (actor) => (await ships.listShipments(actor)).map((s) => s.id);

test("a client sees only their own shipments, another company none", async () => {
  const id = await ship(A.client);
  assert.ok((await ids(A.client)).includes(id));
  for (const staff of [A.admin, A.senior, A.broker, A.sales]) assert.ok((await ids(staff)).includes(id));
  for (const other of [A.client2, B.admin]) {
    assert.ok(!(await ids(other)).includes(id));
    await assert.rejects(ships.getShipment(other, id), denied(404));
    await assert.rejects(ships.addMessage(other, id, "message", "hi"), denied(404));
  }
  await assert.rejects(ships.putShipment(A.client2, { id, name: "mine now", lines: [line()] }), denied(403));
});

test("status, papers and people: each only by those with the permission", async () => {
  const id = await ship(A.client);
  await assert.rejects(ships.setStatus(A.client, id, "released"), denied(403));
  await assert.rejects(ships.addMessage(A.client, id, "document", "CMR"), denied(403));
  await assert.rejects(ships.assignTo(A.client, id, A.broker.id), denied(403));
  await assert.rejects(ships.setClient(A.broker, id, A.client2.id), denied(403));
  await assert.rejects(ships.setStatus(A.broker, id, "nonsense"), denied(422));
  await assert.rejects(ships.assignTo(A.sales, id, A.client.id), denied(422));
  await assert.rejects(ships.assignTo(A.sales, id, B.admin.id), denied(422));

  await ships.assignTo(A.broker, id, A.broker.id); // free, so a declarant may take it
  await assert.rejects(ships.assignTo(A.broker, id, null), denied(403));
  await assert.rejects(ships.setStatus(A.broker, id, "waiting"), denied(422)); // nothing asked for yet
  await ships.addMessage(A.broker, id, "document", "CMR");
  await assert.rejects(ships.setStatus(A.broker, id, "checking"), denied(422)); // the paper is still missing
  let s = await ships.getShipment(A.client, id);
  assert.deepEqual([s.status, s.assignedName, s.missing], ["waiting", "broker", ["CMR"]]);
  const paper = s.messages[0].id;
  await assert.rejects(ships.setReceived(A.client, id, paper, true), denied(403));
  await ships.setReceived(A.sales, id, paper, true);
  s = await ships.getShipment(A.client, id);
  assert.deepEqual([s.status, s.missing], ["new", []]);
  await ships.setStatus(A.broker, id, "declared");
  await ships.setReceived(A.sales, id, paper, false);
  assert.equal((await ships.getShipment(A.client, id)).status, "declared");
});

test("a client's message waits until someone from the company answers", async () => {
  const id = await ship(A.client);
  const waiting = async () => (await ships.listShipments(A.sales)).find((s) => s.id === id).unanswered;
  await ships.addMessage(A.client, id, "message", "Хэзээ гарах вэ?");
  assert.equal(await waiting(), "Хэзээ гарах вэ?");
  await ships.addMessage(A.sales, id, "message", "Маргааш");
  assert.equal(await waiting(), null);
});

test("a code settled by a declarant shows in the client's shipment", async () => {
  const d = { id: randomUUID(), description: "Cotton T-shirt", suggested_code: "610910", chosen_code: "610910", status: "review", candidates: [], nat_code: "61091000" };
  await saveRows(A.client, [d]);
  const id = await ship(A.client, [line({ decision: d.id, open: true })]);
  assert.equal((await ships.getShipment(A.client, id)).checking, 1);
  await resolveRow(A.broker, d.id, "610990", null, "61099010", "material");
  const s = await ships.getShipment(A.client, id);
  assert.deepEqual([s.checking, s.items[0].code, s.items[0].nat], [0, "610990", "61099010"]);
});

test("a review keeps, replaces or refuses the 8-digit code", async () => {
  const send = async () => {
    const d = { id: randomUUID(), description: "Cotton T-shirt", suggested_code: "610910", chosen_code: "610910", status: "review", candidates: [], nat_code: "61091000" };
    await saveRows(A.client, [d]);
    return d.id;
  };
  assert.equal((await resolveRow(A.broker, await send(), "610910", null)).nat_code, "61091000");
  assert.equal((await resolveRow(A.broker, await send(), "610990", null, "61099010", "material")).nat_code, "61099010");
  const id = await send();
  for (const wrong of ["61091000", "6109900", "610990100"]) await assert.rejects(resolveRow(A.broker, id, "610990", null, wrong), denied(422));
});

test("each dashboard loads only what its role may read", async () => {
  await audit(A.admin, "company", "A");
  const c = await dashboardData(A.client);
  assert.deepEqual([c.queue, c.facts, c.users, c.log], [[], [], [], []]);
  assert.ok(c.ships.every((s) => s.createdBy === A.client.id));
  await assert.rejects(recentFacts(A.client), denied(403));
  const a = await dashboardData(A.admin);
  assert.ok(a.facts.length > 0 && a.users.length === 6 && a.log.length > 0);
  assert.deepEqual((await dashboardData(A.sales)).log, []);
  assert.deepEqual(await listAudit(B.admin.companyId), []);
});

test("repeated changes to the AI's code are counted together", () => {
  const f = (over) => ({ status: "resolved", suggested_code: "610910", chosen_code: "610990", description: "x", ...over });
  const pairs = disagreementPairs([f({ description: "newest" }), f(), f({ chosen_code: "610910" }), f({ status: "review" }), f({ chosen_code: "420330" })]);
  assert.deepEqual(pairs.map((p) => [p.chosen_code, p.n, p.example]), [["610990", 2, "newest"], ["420330", 1, "x"]]);
});

test("an invitation works once, for seven days, and is not a session", async () => {
  const u = await users.addUser(A.admin.companyId, { name: "New", email: "new@a.test", role: "broker", password: "password1" });
  const token = signInvite(u.id, u.sessionVersion);
  assert.equal((await invited(token)).id, u.id);
  assert.equal(readToken(token), null);
  assert.equal(readInvite(signToken({ u: u.id, c: u.companyId, r: "admin", v: 1 })), null);
  assert.equal(readInvite(token, Date.now() + 8 * 86_400_000), null);
  await users.setPassword(u.companyId, u.id, "chosen-by-me");
  assert.equal(await invited(token), null);
  const closed = signInvite(u.id, u.sessionVersion + 2);
  await users.setActive(u.companyId, u.id, false);
  assert.equal(await invited(closed), null);
});
