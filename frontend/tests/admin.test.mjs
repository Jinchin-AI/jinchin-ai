// An administrator's work: people and their rights, the overview, the action log, the company's profile, and what an
// error is called. In-memory database. Run: npm test.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { registerHooks } from "node:module";
import { before, test } from "node:test";

registerHooks({
  resolve: (spec, ctx, next) => next(ctx.parentURL?.includes("/src/") && !ctx.parentURL.includes("/node_modules/") && /^\.\.?\//.test(spec) && !/\.\w+$/.test(spec) ? `${spec}.ts` : spec, ctx),
});
process.env.JINCHIN_DB = ":memory:";
process.env.JINCHIN_SESSION_SECRET = "x".repeat(40);
const users = await import("../src/lib/server/users.ts");
const staff = await import("../src/lib/server/staff.ts");
const ships = await import("../src/lib/server/shipments-store.ts");
const { getCompany, updateCompany } = await import("../src/lib/server/company-store.ts");
const { audit, listAudit } = await import("../src/lib/server/audit.ts");
const { describe } = await import("../src/lib/audit.ts");
const { escalateRow, returnRow, saveRows, resolveRow } = await import("../src/lib/server/decisions-store.ts");
const { review, settle } = await import("../src/lib/server/review.ts");
const { dashboardData } = await import("../src/lib/server/dashboard-data.ts");
const { alerts, figures, reviewTime, span } = await import("../src/lib/overview.ts");
const { failed, isSchemaGap, problemOf, storageState } = await import("../src/lib/server/problem.ts");
const { RestError } = await import("../src/lib/server/rest.ts");
const { getDb } = await import("../src/lib/server/db.ts");

const A = {};
let B;
const fresh = async (u) => users.getUser(u.id);
const version = async (u) => (await fresh(u)).sessionVersion;
const denied = (status) => (e) => e.status === status;
const row = (over) => ({ id: randomUUID(), description: "Cotton T-shirt", suggested_code: "610910", chosen_code: "610910", status: "review", candidates: [], nat_code: "61091000", ...over });
const shipFor = async (declarant, name = "INV") => {
  const id = randomUUID();
  await ships.putShipment(A.client, { id, name, lines: [{ decision: null, description: "Cotton T-shirt", code: "610910", nat: "61091000", open: true }] });
  if (declarant) await ships.assignTo(A.sales, id, declarant.id);
  return id;
};
const shipOf = async (id) => (await ships.listShipments(A.admin)).find((s) => s.id === id);

before(async () => {
  A.admin = await users.createCompany({ company: "A", name: "Админ", email: "admin@a.test", password: "password1" });
  for (const [key, role] of [["senior", "senior"], ["broker", "broker"], ["broker2", "broker"], ["sales", "sales"], ["client", "client"]]) {
    A[key] = await users.addUser(A.admin.companyId, { name: key, email: `${key}@a.test`, role, password: "password1" });
  }
  B = await users.createCompany({ company: "B", name: "B", email: "admin@b.test", password: "password1" });
});

test("an administrator reads the work and settles nothing", async () => {
  const id = await shipFor(A.broker);
  const [x] = (await review(A.admin)).items;
  assert.ok(x);
  await assert.rejects(settle(A.admin, x.decision.id, "610910", null, null), denied(403));
  await assert.rejects(returnRow(A.admin, x.decision.id, { text: "x" }), denied(403));
  await assert.rejects(saveRows(A.admin, [row({ id: "bad" })]), denied(422));
  for (const f of [() => ships.assignTo(A.admin, id, A.broker2.id), () => ships.setStatus(A.admin, id, "released"), () => ships.setDue(A.admin, id, "2026-12-30"), () => ships.setPaper(A.admin, id, "invoice", "off"), () => ships.addMessage(A.admin, id, "message", "x"), () => ships.askPapers(A.admin, id, ["packing"]), () => ships.shipmentChoices(A.admin)])
    await assert.rejects(f(), denied(403));
  assert.equal((await ships.getShipment(A.admin, id)).items.length, 1);
});

test("professional work is given beside the administrator's right, and taken away again", async () => {
  await staff.changeAccess(A.admin, A.admin.id, { role: "senior", admin: true }, await version(A.admin));
  const both = await fresh(A.admin);
  assert.deepEqual([both.role, both.admin], ["senior", true]);
  const [x] = (await review(both)).items;
  await resolveRow(both, x.decision.id, "610910", null);
  assert.ok((await staff.listMembers(both)).length === 6);
  await staff.changeAccess(both, both.id, { role: "admin", admin: true }, await version(both));
  assert.deepEqual([(await fresh(both)).role, (await fresh(both)).admin], ["admin", true]);
  // A coordinator who is also an administrator still cannot settle a code.
  const lead = await users.addUser(A.admin.companyId, { name: "lead", email: "lead@a.test", role: "sales", admin: true, password: "password1" });
  await saveRows(A.client, [row()]);
  await assert.rejects(settle(lead, (await review(lead)).items[0].decision.id, "610910", null, null), denied(403));
  await staff.changeAccess(A.admin, lead.id, { role: "sales", admin: false }, await version(lead));
  await assert.rejects(staff.listMembers(await fresh(lead)), /эрхгүй/);
});

test("the company always keeps an administrator, and nobody removes their own right", async () => {
  await assert.rejects(staff.changeAccess(A.admin, A.admin.id, { role: "senior", admin: false }, await version(A.admin)), /өөрөө хасах/);
  await assert.rejects(staff.closeAccess(A.admin, A.admin.id, await version(A.admin)), /Өөрийгөө/);
  await assert.rejects(staff.renewLink(A.admin, A.admin.id), /Тохиргоо/);
  const x = await users.createCompany({ company: "C", name: "x", email: "x@c.test", password: "password1" });
  const y = await users.addUser(x.companyId, { name: "y", email: "y@c.test", role: "broker", admin: true, password: "password1" });
  // Both remove the other at the same moment: one stays.
  const did = await Promise.allSettled([staff.closeAccess(x, y.id, 1), staff.changeAccess(y, x.id, { role: "senior", admin: false }, 1)]);
  assert.equal(did.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal((await users.listUsers(x.companyId)).filter((u) => u.admin && u.active).length, 1);
});

test("rights: only real ones, only in the company, and never over a change made meanwhile", async () => {
  const v = await version(A.broker);
  await assert.rejects(staff.changeAccess(A.admin, A.broker.id, { role: "client", admin: false }, v), /Шинэ бүртгэл/);
  await assert.rejects(staff.changeAccess(A.admin, A.client.id, { role: "broker", admin: false }, await version(A.client)), /Шинэ бүртгэл/);
  await assert.rejects(staff.changeAccess(A.admin, A.sales.id, { role: "admin", admin: false }, 1), /буруу/);
  await assert.rejects(staff.changeAccess(A.admin, A.sales.id, { role: "senior", admin: false }, 99), /өөр хүн/);
  await assert.rejects(staff.closeAccess(A.admin, A.sales.id, 99), /өөр хүн/);
  await assert.rejects(staff.changeAccess(B, A.sales.id, { role: "senior", admin: false }, 1), /олдсонгүй/);
  for (const who of [A.senior, A.broker, A.sales, A.client]) {
    await assert.rejects(staff.listMembers(who), /эрхгүй/);
    await assert.rejects(staff.invite(who, { name: "x", email: "z@a.test", role: "broker", admin: false }), /эрхгүй/);
    await assert.rejects(staff.closeAccess(who, A.sales.id, 1), /эрхгүй/);
  }
  assert.equal((await fresh(A.sales)).role, "sales");
  // Nothing changed, so nobody is signed out.
  assert.equal(await staff.changeAccess(A.admin, A.sales.id, { role: "sales", admin: false }, 1), null);
  assert.equal(await version(A.sales), 1);
});

test("someone who can no longer work hands their open shipments over", async () => {
  const id = await shipFor(A.broker2, "HAND");
  const done = await shipFor(A.broker2, "OLD");
  getDb().prepare("UPDATE shipments SET status = 'released' WHERE id = ?").run(done);
  const v = await version(A.broker2);
  await assert.rejects(staff.closeAccess(A.admin, A.broker2.id, v), /1 нээлттэй ачаа/);
  for (const to of [A.sales.id, A.broker2.id, B.id, "nobody"]) await assert.rejects(staff.closeAccess(A.admin, A.broker2.id, v, to), /мэдүүлэгчээ/);
  assert.equal((await fresh(A.broker2)).active, true);
  // Still a declarant's work, so nothing has to move.
  assert.equal((await staff.changeAccess(A.admin, A.broker2.id, { role: "senior", admin: false }, v)).moved, null);
  assert.deepEqual((await staff.closeAccess(A.admin, A.broker2.id, await version(A.broker2), A.broker.id)).moved, { name: "broker", count: 1 });
  assert.equal((await shipOf(id)).assignedTo, A.broker.id);
  assert.equal((await shipOf(done)).assignedTo, A.broker2.id);
  assert.equal(await users.checkLogin("broker2@a.test", "password1"), null);
  await staff.openAccess(A.admin, A.broker2.id, await version(A.broker2));
  await staff.changeAccess(A.admin, A.broker2.id, { role: "broker", admin: false }, await version(A.broker2));
  assert.ok(await users.checkLogin("broker2@a.test", "password1"));
});

test("only signing in makes an invited person a member", async () => {
  const { user } = await staff.invite(A.admin, { name: "late", email: "late@a.test", role: "broker", admin: false });
  const joined = async () => (await staff.listMembers(A.admin)).find((m) => m.id === user.id).joined;
  await staff.changeAccess(A.admin, user.id, { role: "senior", admin: false }, 1);
  await staff.renewLink(A.admin, user.id);
  assert.equal(await joined(), false);
  await users.recordLogin(user.id);
  assert.equal(await joined(), true);
});

test("a code sent back to a declarant who left is any declarant's", async () => {
  const [r] = [row({ description: "Orphan" })];
  await saveRows(A.broker2, [r]);
  await escalateRow(A.broker2, r.id, { reason: "unsure", text: "x" }).catch(() => escalateRow(A.broker2, r.id, { reason: "other", text: "x" }));
  await returnRow(A.senior, r.id, { text: "back" });
  const sees = async () => (await review(A.broker)).items.some((x) => x.decision.id === r.id);
  assert.equal(await sees(), false);
  await staff.closeAccess(A.admin, A.broker2.id, await version(A.broker2));
  assert.equal(await sees(), true);
});

test("figures say what they are measured against", async () => {
  const now = Date.parse("2026-12-22T04:00:00Z");
  const ago = (h) => new Date(now - h * 3_600_000).toISOString();
  const f = (over) => ({ status: "resolved", suggested_code: "610910", chosen_code: "610910", created_at: ago(10), resolved_at: ago(8), ...over });
  const facts = [f(), f({ resolved_at: ago(4) }), f({ chosen_code: "610990", created_at: ago(24 * 10), resolved_at: ago(24 * 9) }), f({ status: "accepted", resolved_at: null }), f({ status: "review", resolved_at: null })];
  assert.deepEqual(reviewTime(facts), { median: 6 * 3_600_000, n: 3 });
  assert.equal(reviewTime([]), null);
  assert.deepEqual([span(20_000), span(5 * 3_600_000), span(3 * 86_400_000)], ["1 мин", "5 цаг", "3 өдөр"]);
  const by = Object.fromEntries(figures({ now, ships: [], queue: [{ holder: "senior", since: ago(72) }], facts, users: [] }).map((x) => [x.label, x]));
  assert.deepEqual([by["7 хоногт шийдсэн код"].value, by["7 хоногт шийдсэн код"].note], ["3", "Өмнөх 7 хоногт 1"]);
  assert.ok(by["Шийдвэр хүлээж буй код"].warn && /3 өдөр/.test(by["Шийдвэр хүлээж буй код"].note));
  // Four codes are too few for a percentage.
  assert.equal(by["AI-ийн код хэвээр үлдсэн"].value, "3 / 4");
  const many = figures({ now, ships: [], queue: [], facts: Array.from({ length: 20 }, (_, i) => f(i ? {} : { chosen_code: "610990" })), users: [] });
  assert.equal(many.find((x) => /хэвээр/.test(x.label)).value, "95%");
  assert.ok(figures({ now, ships: [], queue: [], facts: [], users: [] }).every((x) => !/NaN|Infinity/.test(x.value + x.note)));
});

test("what needs an administrator is found, and goes away", async () => {
  const d = await dashboardData(A.admin);
  const ids = (over, c = d.company) => alerts({ ...d, ...over }, c).map((a) => a.id);
  assert.ok(ids({}).includes("profile") && ids({}).includes("admin"));
  const nobody = d.users.filter((u) => u.admin);
  assert.ok(ids({ users: nobody }).includes("nobody"));
  const held = { ...d.ships[0], status: "checking", assignedTo: A.broker2.id };
  assert.ok(ids({ ships: [held] }).includes("stuck"));
  assert.deepEqual(ids({ ships: [], queue: [], users: [...d.users.filter((u) => u.active).map((u) => ({ ...u, joined: true })), { ...nobody[0], id: "2" }] }, { ...d.company, regNo: "1234567", phone: "99112233", address: "УБ" }), []);
  // A role's own dashboard does not get what only the administrator's layout reads.
  const s = await dashboardData(A.senior);
  assert.deepEqual([s.log, s.company], [[], null]);
});

test("the action log says what became what, and can be narrowed", async () => {
  await audit(A.admin, "user_role", "broker", { from: "Гаалийн мэдүүлэгч", to: "Ахлах мэргэжилтэн" });
  await audit(A.sales, "status", "INV", { from: "new", to: "checking", ref: "/shipments/x" });
  await audit(A.broker, "resolve", "Shirt", { from: "6109.10.00", to: "6109.90.10" });
  await audit(B, "company", "Утас", { from: "a", to: "b" });
  const log = await listAudit(A.admin.companyId);
  const said = log.map(describe);
  assert.ok(said.some((x) => x.title === "Ачааны төлөв өөрчилсөн" && x.from === "Шинэ" && x.to === "Шалгаж байна"));
  assert.ok(said.some((x) => x.title === "Код засаж баталсан" && x.to === "6109.90.10"));
  assert.ok(!log.some((a) => a.user_id === B.id));
  assert.ok((await listAudit(A.admin.companyId, { group: "people" })).every((a) => a.action.startsWith("user_")));
  assert.deepEqual((await listAudit(A.admin.companyId, { user: A.sales.id })).map((a) => a.action), ["status"]);
  assert.equal((await listAudit(A.admin.companyId, { before: log.at(-1).created_at })).length, 0);
  // Entries from before old and new values were kept read as they were written.
  assert.deepEqual(describe({ id: "1", user_id: "u", action: "user_access", detail: "Бат: хаасан", old_value: null, new_value: null, ref: null, created_at: "" }), { title: "Нэвтрэх эрх өөрчилсөн", subject: "Бат: хаасан", from: null, to: null });
});

test("the company's profile: checked, only by an administrator, and each change named", async () => {
  const ok = { name: "A ХХК", regNo: "1234567", phone: "9911-2233", email: "Info@A.test", address: "УБ", quoteDays: "14", terms: "50% урьдчилгаа" };
  for (const bad of [{ regNo: "12" }, { phone: "abc" }, { email: "x" }, { quoteDays: "0" }, { name: " " }, { terms: "x".repeat(1001) }]) await assert.rejects(updateCompany(A.admin, { ...ok, ...bad }), users.UserError);
  await assert.rejects(updateCompany(A.sales, ok), /эрхгүй/);
  const did = await updateCompany(A.admin, ok);
  assert.deepEqual(did.find((c) => c.field === "Нэр"), { field: "Нэр", from: "A", to: "A ХХК" });
  assert.equal(did.length, 7);
  assert.deepEqual(await updateCompany(A.admin, ok), []);
  const c = await getCompany(A.admin.companyId);
  assert.deepEqual([c.name, c.email, c.quoteDays], ["A ХХК", "info@a.test", 14]);
  assert.equal((await fresh(A.sales)).companyName, "A ХХК");
  assert.equal((await getCompany(B.companyId)).regNo, null);
});

test("an error says whether the database is behind, silent, or the site itself failed", async () => {
  assert.ok(isSchemaGap(new RestError("x", 404, "PGRST205")) && isSchemaGap(new Error("no such column: d.changed_from")));
  assert.deepEqual([new RestError("x", 400, "42703"), new RestError("x", 500, null), new TypeError("fetch failed", { cause: 1 }), new TypeError("holderOf is not a function")].map((e) => problemOf(e).kind), ["schema", "database", "database", "site"]);
  const log = console.error;
  const lines = [];
  console.error = (...a) => lines.push(a[0]);
  const r = failed("review list", new TypeError("holderOf is not a function"));
  console.error = log;
  const { detail } = await r.json();
  assert.equal(r.status, 500);
  // The page shows a number, the log has the same one; the inner message stays in the log.
  const ref = detail.match(/дугаар: (\w{4,6})/)[1];
  assert.ok(lines[0].includes(ref) && !detail.includes("holderOf") && !/сан/.test(detail));
  assert.deepEqual(await storageState(), { where: "local", missing: [], down: false });
});

test("the database check: a table the server may only add to is there, a silent database is down", async () => {
  const saved = { url: process.env.JINCHIN_REST_URL, key: process.env.SUPABASE_SECRET_KEY, fetch: globalThis.fetch, log: console.error };
  process.env.JINCHIN_REST_URL = "http://rest.test";
  process.env.SUPABASE_SECRET_KEY = "sb_secret_test";
  const answer = (status, body) => new Response(JSON.stringify(body), { status });
  console.error = () => {};
  try {
    globalThis.fetch = async (url) =>
      String(url).includes("app_demo_requests")
        ? answer(401, { code: "42501", message: "permission denied for table app_demo_requests" })
        : String(url).includes("quote_days")
          ? answer(400, { code: "42703", message: "column app_companies.quote_days does not exist" })
          : answer(200, []);
    assert.deepEqual(await storageState(), { where: "supabase", missing: ["supabase_v11_admin.sql"], down: false });
    globalThis.fetch = async () => answer(500, { code: null, message: "boom" });
    assert.deepEqual(await storageState(), { where: "supabase", missing: [], down: true });
  } finally {
    globalThis.fetch = saved.fetch;
    console.error = saved.log;
    if (saved.url === undefined) delete process.env.JINCHIN_REST_URL;
    else process.env.JINCHIN_REST_URL = saved.url;
    if (saved.key === undefined) delete process.env.SUPABASE_SECRET_KEY;
    else process.env.SUPABASE_SECRET_KEY = saved.key;
  }
});

test("one saved row that cannot be read does not take the review page down", async () => {
  const r = row({ description: "Broken" });
  await saveRows(A.client, [r]);
  getDb().prepare("UPDATE decisions SET candidates = '{oops' WHERE id = ?").run(r.id);
  assert.deepEqual((await review(A.senior)).items.find((x) => x.decision.id === r.id).decision.candidates, []);
});
