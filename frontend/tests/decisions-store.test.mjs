// A company's codes on the server: who may save, see and settle what. In-memory database. Run: npm test.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { registerHooks } from "node:module";
import { before, test } from "node:test";

registerHooks({
  resolve: (spec, ctx, next) =>
    next(ctx.parentURL?.includes("/src/") && !ctx.parentURL.includes("/node_modules/") && /^\.\.?\//.test(spec) && !/\.\w+$/.test(spec) ? `${spec}.ts` : spec, ctx),
});
process.env.JINCHIN_DB = ":memory:";
const users = await import("../src/lib/server/users.ts");
const { listRows, memoryRows, resolveRow, saveRows, workspaceOf, DecisionError } = await import("../src/lib/server/decisions-store.ts");

const A = {};
const B = {};
before(async () => {
  const admin = await users.createCompany({ company: "A ХХК", name: "Админ", email: "admin@a.test", password: "password1" });
  A.admin = admin;
  A.x = await users.addClient(admin.companyId, "Импортлогч X");
  A.y = await users.addClient(admin.companyId, "Импортлогч Y");
  for (const role of ["senior", "broker", "sales"]) {
    A[role] = await users.addUser(admin.companyId, { name: role, email: `${role}@a.test`, role, password: "password1" });
  }
  A.client = await users.addUser(admin.companyId, { name: "client", email: "client@a.test", role: "client", password: "password1", clientId: A.x.id });
  A.client2 = await users.addUser(admin.companyId, { name: "client2", email: "client2@a.test", role: "client", password: "password1", clientId: A.y.id });
  A.clientX2 = await users.addUser(admin.companyId, { name: "clientX2", email: "clientx2@a.test", role: "client", password: "password1", clientId: A.x.id });
  B.admin = await users.createCompany({ company: "B ХХК", name: "B", email: "admin@b.test", password: "password1" });
  // An outsider with every professional right: what stops them is the company, not the role.
  await users.setAccess(B.admin.companyId, B.admin.id, { role: "senior", admin: true });
  B.admin = await users.getUser(B.admin.id);
});

const row = (over = {}) => ({
  id: randomUUID(),
  description: "Cotton T-shirt",
  suggested_code: "610910",
  chosen_code: "610910",
  status: "accepted",
  candidates: [{ rank: 1, hs6: "610910", text: "T-shirts, of cotton", similarity: 0.9 }],
  nat_code: "61091000",
  confidence: 0.95,
  ...over,
});

test("a client's or sales person's 'approved' row is stored as sent for checking", async () => {
  const c = row();
  const s = row({ description: "Wool scarf", chosen_code: "611710", suggested_code: "611710", nat_code: null });
  await saveRows(A.client, [c]);
  await saveRows(A.sales, [s]);
  const byId = Object.fromEntries((await listRows(A.admin)).map((d) => [d.id, d]));
  assert.equal(byId[c.id].status, "review");
  assert.equal(byId[c.id].submitted_role, "client");
  assert.equal(byId[c.id].created_by_name, "client");
  assert.equal(byId[s.id].status, "review");
});

test("a declarant's approved row stays approved and feeds the company memory", async () => {
  const r = row({ description: "Steel bolts M8", suggested_code: "731815", chosen_code: "731815", nat_code: null });
  await saveRows(A.broker, [r]);
  assert.equal((await listRows(A.broker)).find((d) => d.id === r.id).status, "accepted");
  assert.ok((await memoryRows(A.sales)).some((m) => m.description === "Steel bolts M8"));
  // Staff learn from it; a client company's memory holds only its own workspace.
  assert.ok((await memoryRows(A.senior)).some((m) => m.description === "Steel bolts M8"));
  assert.ok(!(await memoryRows(A.client)).some((m) => m.description === "Steel bolts M8"));
  assert.ok(!(await memoryRows(B.admin)).some((m) => m.description === "Steel bolts M8"));
});

test("saving the same id twice keeps one row; a bad row stops the whole save", async () => {
  const r = row({ description: "Leather belt", suggested_code: "420330", chosen_code: "420330", nat_code: null });
  assert.equal(await saveRows(A.broker, [r]), 1);
  assert.equal(await saveRows(A.broker, [r]), 0);
  const good = row({ description: "Good one" });
  await assert.rejects(saveRows(A.broker, [good, row({ chosen_code: "61A910" })]), (e) => e instanceof DecisionError && e.status === 422);
  assert.ok(!(await listRows(A.admin)).some((d) => d.id === good.id));
  await assert.rejects(saveRows(A.broker, []), DecisionError);
  await assert.rejects(saveRows(A.broker, "nope"), DecisionError);
  await assert.rejects(saveRows(A.broker, [row({ status: "resolved" })]), DecisionError);
});

test("companies never see each other's rows, and a client sees only their own", async () => {
  const mine = row({ description: "Only for client2" });
  await saveRows(A.client2, [mine]);
  assert.ok(!(await listRows(B.admin)).some((d) => d.company_id || d.description === "Only for client2"));
  assert.ok(!(await listRows(A.client)).some((d) => d.id === mine.id));
  assert.ok((await listRows(A.client2)).every((d) => d.created_by_name === "client2"));
  assert.ok((await listRows(A.broker)).some((d) => d.id === mine.id));
});

test("the review queue: a declarant gets clients' and sales rows, a senior gets everything", async () => {
  const escalated = row({ description: "Hard one", status: "review" });
  await saveRows(A.broker, [escalated]);
  const forBroker = await listRows(A.broker, "review");
  assert.ok(forBroker.length > 0 && forBroker.every((d) => d.submitted_role === "client" || d.submitted_role === "sales"));
  assert.ok(!forBroker.some((d) => d.id === escalated.id));
  assert.ok((await listRows(A.senior, "review")).some((d) => d.id === escalated.id));
});

test("settling: only once, only by the right person, only inside the company", async () => {
  const fromClient = row({ description: "Client sent" });
  const fromBroker = row({ description: "Broker escalated", status: "review" });
  await saveRows(A.client, [fromClient]);
  await saveRows(A.broker, [fromBroker]);

  await assert.rejects(resolveRow(A.broker, fromBroker.id, "610910", null), (e) => e.status === 403);
  await assert.rejects(resolveRow(A.sales, fromClient.id, "610910", null), (e) => e.status === 403);
  await assert.rejects(resolveRow(B.admin, fromClient.id, "610910", null), (e) => e.status === 404);
  await assert.rejects(resolveRow(A.broker, fromClient.id, "61091", null), (e) => e.status === 422);
  await assert.rejects(resolveRow(A.broker, "not-an-id", "610910", null), (e) => e.status === 404);

  const done = await resolveRow(A.broker, fromClient.id, "610990", "Нэхмэл биш, сүлжмэл", "61099010", "material");
  assert.equal(done.status, "resolved");
  assert.equal(done.chosen_code, "610990");
  assert.equal(done.changed, true);
  assert.equal(done.resolved_by_name, "broker");
  assert.equal(done.created_by_name, "client");
  await assert.rejects(resolveRow(A.senior, fromClient.id, "610910", null), (e) => e.status === 409);

  assert.equal((await resolveRow(A.senior, fromBroker.id, "610910", null)).resolved_by_name, "senior");
});

test("the newest rows come first, also when saved together", async () => {
  const [one, two] = [row({ description: "First of two" }), row({ description: "Second of two" })];
  await saveRows(A.broker, [one, two]);
  const list = (await listRows(A.broker)).map((d) => d.description);
  assert.ok(list.indexOf("Second of two") < list.indexOf("First of two"), JSON.stringify(list.slice(0, 4)));
});

test("workspaces: a client company's people share one; staff open one, their own work, or all", async () => {
  const fromX = row({ description: "Sent by X" });
  const ownWork = row({ description: "Brokerage own work" });
  const forY = row({ description: "Prepared for Y" });
  await saveRows(A.client, [fromX], await workspaceOf(A.client, null));
  await saveRows(A.broker, [ownWork], await workspaceOf(A.broker, "own"));
  await saveRows(A.broker, [forY], await workspaceOf(A.broker, A.y.id));
  const names = (list) => list.map((d) => d.description);

  // A colleague at the same client company sees it; the other client company does not.
  assert.ok(names(await listRows(A.clientX2)).includes("Sent by X"));
  assert.ok(!names(await listRows(A.client2)).includes("Sent by X"));
  // What a declarant prepared in Y's workspace shows up for Y's people, named after the client.
  const forYRow = (await listRows(A.client2)).find((d) => d.description === "Prepared for Y");
  assert.equal(forYRow?.client_name, "Импортлогч Y");
  assert.ok(!names(await listRows(A.client)).includes("Prepared for Y"));

  const ws = async (asked) => names(await listRows(A.broker, undefined, 200, await workspaceOf(A.broker, asked)));
  assert.ok((await ws(A.x.id)).includes("Sent by X") && !(await ws(A.x.id)).includes("Prepared for Y"));
  assert.ok((await ws("own")).includes("Brokerage own work") && !(await ws("own")).includes("Sent by X"));
  const all = await ws(null);
  assert.ok(["Sent by X", "Brokerage own work", "Prepared for Y"].every((n) => all.includes(n)));
});

test("workspaces: another brokerage's client company cannot be opened, and memory stays inside a client", async () => {
  const other = await users.addClient(B.admin.companyId, "B's client");
  assert.deepEqual(await workspaceOf(A.broker, other.id), { kind: "all" });
  assert.deepEqual(await workspaceOf(A.broker, "not-an-id"), { kind: "all" });
  // A client user's workspace is theirs whatever they ask for.
  assert.deepEqual(await workspaceOf(A.client, A.y.id), { kind: "client", id: A.x.id });

  await saveRows(A.broker, [row({ description: "Approved for X only", status: "accepted" })], await workspaceOf(A.broker, A.x.id));
  assert.ok((await memoryRows(A.client)).some((m) => m.description === "Approved for X only"));
  assert.ok(!(await memoryRows(A.client2)).some((m) => m.description === "Approved for X only"));
  assert.ok((await memoryRows(A.broker)).some((m) => m.description === "Approved for X only"));
});
