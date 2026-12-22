// Client companies: their people share shipments and codes, other client companies see none of it, and staff can open one at a time.
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { registerHooks } from "node:module";

// The app's modules import each other without the extension, as Next.js allows; plain Node needs it.
registerHooks({ resolve: (s, c, next) => next(s.startsWith(".") && !/\.\w+$/.test(s) ? `${s}.ts` : s, c) });
process.env.JINCHIN_DB = ":memory:";
const users = await import("../src/lib/server/users.ts");
const staff = await import("../src/lib/server/staff.ts");
const customers = await import("../src/lib/server/customers-store.ts");
const { getDb } = await import("../src/lib/server/db.ts");
const { memoryRows, saveRows, workspaceOf, recentFacts } = await import("../src/lib/server/decisions-store.ts");
const { review, historyRows } = await import("../src/lib/server/review.ts");
const ships = await import("../src/lib/server/shipments-store.ts");
const { listQuotes, quoteClients, saveQuote } = await import("../src/lib/server/quotes-store.ts");

const A = {};
const P = "password1";
const add = (name, role, more) => users.addUser(A.admin.companyId, { name, email: `${name}@a.test`, role, password: P, ...more });
before(async () => {
  A.admin = await users.createCompany({ company: "A", name: "admin", email: "admin@a.test", password: P });
  A.x = await users.addClient(A.admin.companyId, "X ХХК");
  A.y = await users.addClient(A.admin.companyId, "Y ХХК");
  for (const role of ["senior", "broker", "sales"]) A[role] = await add(role, role);
  A.x1 = await add("x1", "client", { clientId: A.x.id });
  A.x2 = await add("x2", "client", { clientId: A.x.id });
  A.y1 = await add("y1", "client", { clientId: A.y.id });
});
const missing = (e) => e.status === 404;
const row = (description, more = {}) => ({ id: randomUUID(), description, suggested_code: "420221", chosen_code: "420221", nat_code: "42022110", candidates: [{ hs6: "420221", text: "bag", similarity: 0.9 }], status: "review", ...more });
async function send(who, name, ws, more = {}) {
  const r = row(`${name} goods`);
  const id = randomUUID();
  if (who.role !== "client") await saveRows(who, [r], ws);
  await ships.putShipment(who, { id, name, lines: [{ description: r.description, code: "420221", nat: "42022110", decision: r.id }], ...(who.role === "client" && { rows: [r] }), ...more }, ws);
  return { id, decision: r.id };
}
const names = async (who, ws) => (await ships.listShipments(who, ws)).map((s) => s.name);

test("the people of a client company share its shipments; another client company sees nothing", async () => {
  const { id } = await send(A.x1, "from x1");
  assert.ok((await names(A.x2)).includes("from x1") && !(await names(A.y1)).includes("from x1"));
  const seen = await ships.getShipment(A.x2, id);
  assert.equal(seen.items[0].code, "420221");
  await assert.rejects(ships.getShipment(A.y1, id), missing);
  await assert.rejects(ships.addMessage(A.y1, id, "message", "сайн уу"), missing);
  assert.ok((await ships.clientProducts(A.x2)).some((p) => p.description === "from x1 goods"));
  assert.ok(!(await ships.clientProducts(A.y1)).some((p) => p.description === "from x1 goods"));
  // A question to the client is answered by whoever of them reads it.
  await ships.ask(A.broker, id, 0, "Ямар материал вэ?");
  const q = (await ships.getShipment(A.x2, id)).messages.find((m) => m.kind === "question");
  await assert.rejects(ships.answer(A.y1, id, q.id, "арьс"), missing);
  await ships.answer(A.x2, id, q.id, "арьс");
  assert.equal((await ships.listShipments(A.senior)).find((s) => s.id === id).clientName, "X ХХК · x1");
});

test("staff open one workspace, their own work, or everything; asking for another company's changes nothing", async () => {
  const wsY = await workspaceOf(A.broker, A.y.id);
  await send(A.broker, "for y", wsY);
  await send(A.broker, "own work", await workspaceOf(A.broker, "own"));
  assert.ok((await names(A.y1)).includes("for y") && !(await names(A.x1)).includes("for y"));
  const y = await names(A.broker, wsY);
  assert.ok(y.includes("for y") && !y.includes("own work") && !y.includes("from x1"));
  const own = await names(A.broker, { kind: "own" });
  assert.ok(own.includes("own work") && !own.includes("for y"));
  assert.ok(["for y", "own work", "from x1"].every((n) => y.concat(own, "from x1").includes(n)) && (await names(A.broker)).length >= 3);
  const of = async (list) => (await list).map((r) => r.description);
  assert.ok((await of(historyRows(A.senior, wsY))).includes("for y goods") && !(await of(historyRows(A.senior, wsY))).includes("from x1 goods"));
  const inX = (await review(A.senior, { kind: "client", id: A.x.id })).items;
  assert.ok(inX.length > 0 && inX.every((i) => i.decision.client_name === "X ХХК"));
  assert.ok((await recentFacts(A.senior, undefined, wsY)).length < (await recentFacts(A.senior)).length);
  const other = await users.createCompany({ company: "B", name: "b", email: "b@b.test", password: P });
  const theirs = await users.addClient(other.companyId, "B client");
  assert.deepEqual(await workspaceOf(A.broker, theirs.id), { kind: "all" });
  assert.deepEqual(await workspaceOf(A.x1, A.y.id), { kind: "client", id: A.x.id });
});

test("the client staff choose for a shipment decides whose it and its codes are, also when it changes", async () => {
  const { id, decision } = await send(A.broker, "chosen", { kind: "own" }, { clientId: A.x1.id });
  const holds = async (who) => [(await names(who)).includes("chosen"), (await ships.clientProducts(who)).some((p) => p.description === "chosen goods")];
  assert.deepEqual([await holds(A.x2), await holds(A.y1)], [[true, true], [false, false]]);
  await ships.setClient(A.sales, id, A.y1.id);
  assert.deepEqual([await holds(A.x2), await holds(A.y1)], [[false, false], [true, true]]);
  assert.equal(getDb().prepare("SELECT client_id FROM decisions WHERE id = ?").get(decision).client_id, A.y.id);
  await ships.setClient(A.sales, id, null);
  assert.deepEqual([await holds(A.x2), await holds(A.y1)], [[false, false], [false, false]]);
});

test("an approved code made for one client company never reaches another's memory", async () => {
  await saveRows(A.senior, [row("Secret goods", { status: "accepted" })], { kind: "client", id: A.x.id });
  const knows = async (who) => (await memoryRows(who)).some((m) => m.description === "Secret goods");
  assert.deepEqual([await knows(A.x2), await knows(A.y1), await knows(A.broker)], [true, false, true]);
});

test("a client user always has a company; moving them signs them out and leaves the work where it was", async () => {
  await assert.rejects(add("nobody", "client"), /компанийг сонгоно/);
  await assert.rejects(add("dup", "client", { newClient: "x ххк" }), /аль хэдийн/);
  const count = (await users.listClients(A.admin.companyId)).length;
  await assert.rejects(users.addUser(A.admin.companyId, { name: "x1", email: "x1@a.test", role: "client", password: P, newClient: "Шинэ" }));
  assert.equal((await users.listClients(A.admin.companyId)).length, count, "no company without its person");
  const { user } = await staff.invite(A.admin, { name: "mover", email: "mover@a.test", role: "client", admin: false, clientId: A.x.id });
  await assert.rejects(staff.moveClient(A.sales, user.id, A.y.id, user.sessionVersion), /эрхгүй/);
  await send(user, "mover's");
  assert.deepEqual(await staff.moveClient(A.admin, user.id, A.y.id, user.sessionVersion), { name: "mover", from: "X ХХК", to: "Y ХХК" });
  const moved = await users.getUser(user.id);
  assert.ok(moved.sessionVersion > user.sessionVersion);
  assert.ok(!(await names(moved)).includes("mover's") && (await names(A.x1)).includes("mover's"));
  await assert.rejects(staff.moveClient(A.admin, A.broker.id, A.x.id, A.broker.sessionVersion), /харилцагчийг/);
});

test("registering a customer makes a client company, or adds a person to one; renaming keeps both names together", async () => {
  const c = await customers.addCustomer(A.sales, { name: "Номин", email: "nomin@x.test" });
  assert.equal((await users.getUser(c.id)).clientName, "Номин");
  const two = await customers.addCustomer(A.sales, { name: "Бат", email: "bat@x.test", client: (await users.getUser(c.id)).clientId });
  assert.equal((await users.getUser(two.id)).clientName, "Номин");
  await customers.updateCustomer(A.sales, c.id, { name: "Номин Импорт" });
  assert.equal((await users.getUser(two.id)).clientName, "Номин Импорт");
  await assert.rejects(customers.addCustomer(A.sales, { name: "Z", email: "z@x.test", client: randomUUID() }), /сонгоно/);
});

test("quotes follow the workspace of their client", async () => {
  const input = { lines: [{ id: 1, name: "Bag", qty: "1", price: "1", origin: "" }], currency: "USD", freight: "", fee: "", certificate: false, results: {}, picks: {} };
  const sheet = { lines: [{ name: "Bag", code: "420221", check: true, flags: [] }] };
  const quote = (clientId, tail) => saveQuote(A.sales, { id: randomUUID(), number: `ҮС-20261222-${tail}`, days: 14, clientId, clientName: "Хэн нэгэн", input, sheet });
  await quote(A.x1.id, "AAAA");
  await quote(null, "BBBB");
  const numbers = async (ws) => (await listQuotes(A.sales, ws)).map((q) => q.number.slice(-4));
  assert.deepEqual([await numbers({ kind: "client", id: A.x.id }), await numbers({ kind: "client", id: A.y.id }), await numbers({ kind: "own" })], [["AAAA"], [], ["BBBB"]]);
  assert.ok((await quoteClients(A.sales, { kind: "client", id: A.y.id })).every((c) => c.name.startsWith("Y ХХК")));
});

test("an account from before client companies keeps its own shipments and codes", async () => {
  const old = await add("old", "client", { newClient: "Хуучин" });
  getDb().prepare("UPDATE users SET client_id = NULL WHERE id = ?").run(old.id);
  const me = await users.getUser(old.id);
  assert.equal(me.clientId, null);
  await send(me, "old one");
  assert.ok((await names(me)).includes("old one") && (await ships.clientProducts(me)).length === 1);
  assert.ok(!(await names(A.x1)).includes("old one"));
  // Once given a company they still see what they sent before.
  await users.setClient(me.companyId, me.id, A.x.id);
  assert.ok((await names(await users.getUser(me.id))).includes("old one"));
  await assert.rejects(ships.getShipment(A.x1, (await ships.listShipments(me)).find((s) => s.name === "old one").id), missing);
});
