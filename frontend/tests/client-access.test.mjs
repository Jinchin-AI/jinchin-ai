// What a client can reach, send and answer. In-memory database. Run: npm test.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { join } from "node:path";
import { before, test } from "node:test";

registerHooks({
  resolve: (spec, ctx, next) =>
    next(ctx.parentURL?.includes("/src/") && !ctx.parentURL.includes("/node_modules/") && /^\.\.?\//.test(spec) && !/\.\w+$/.test(spec) ? `${spec}.ts` : spec, ctx),
});
process.env.JINCHIN_DB = ":memory:";
process.env.JINCHIN_SESSION_SECRET = "x".repeat(40);
const users = await import("../src/lib/server/users.ts");
const ships = await import("../src/lib/server/shipments-store.ts");
const { listRows, memoryRows, resolveRow, saveRows } = await import("../src/lib/server/decisions-store.ts");
const { asksClient, progress } = await import("../src/lib/shipment.ts");
const { isOwn, keep, MAX_SHIPMENTS } = await import("../src/lib/draft.ts");

const A = {};
let other;
before(async () => {
  A.admin = await users.createCompany({ company: "A", name: "Админ", email: "admin@a.test", password: "password1" });
  for (const [key, role] of [["senior", "senior"], ["broker", "broker"], ["sales", "sales"], ["client", "client"], ["client2", "client"], ["moved", "sales"]]) {
    A[key] = await users.addUser(A.admin.companyId, { name: key, email: `${key}@a.test`, role, password: "password1", ...(role === "client" && { newClient: key }) });
  }
  other = await users.createCompany({ company: "B", name: "B", email: "admin@b.test", password: "password1" });
  // An outsider with every professional right: what stops them is the company, not the role.
  await users.setAccess(other.companyId, other.id, { role: "senior", admin: true });
  other = await users.getUser(other.id);
});

const denied = (status) => (e) => e.status === status;
let n = 0;
const product = (over = {}) => ({ decision: null, description: `Product ${++n}`, code: "610910", nat: "61091000", open: false, ...over });
const rowOf = (l, over = {}) => ({
  id: l.decision, description: l.description, suggested_code: l.code, chosen_code: l.code, status: "accepted", candidates: [], nat_code: l.nat, confidence: 0.7, reason: "secret reasoning", model: "m", ...over,
});
async function send(actor, lines = [product({ decision: randomUUID() })], over = {}) {
  const id = randomUUID();
  await ships.putShipment(actor, { id, name: "invoice.xlsx", lines, rows: lines.filter((l) => l.decision).map((l) => rowOf(l)), ...over });
  return id;
}
const get = ships.getShipment;

test("every API route and server action file asks who is signed in", () => {
  const open = ["login/actions.ts", "contact/actions.ts", "invite/actions.ts"]; // for people without a session
  const files = readdirSync("src/app", { recursive: true }).filter((f) => /(^|\/)(route|actions)\.ts$/.test(f) && !open.includes(f));
  assert.ok(files.length >= 8);
  for (const f of files) assert.match(readFileSync(join("src/app", f), "utf8"), /await (currentUser|requireUser)\(/, f);
});

test("a submission arrives whole: codes for checking, the shipment and the note", async () => {
  const lines = [product({ decision: randomUUID() }), product({ decision: randomUUID() })];
  const id = await send(A.client, lines, { note: "Яаралтай" });
  const s = await get(A.client, id);
  assert.deepEqual([s.checking, s.products, s.status, s.messages.map((m) => m.text)], [2, 2, "new", ["Яаралтай"]]);
  const inbox = await listRows(A.broker, "review");
  for (const l of lines) assert.ok(inbox.some((d) => d.id === l.decision)); // "accepted" from a client is still for checking
});

test("a client cannot pass a code off as checked", async () => {
  const theirs = product({ decision: randomUUID() });
  await saveRows(A.client2, [rowOf(theirs)]);
  await resolveRow(A.broker, theirs.decision, "610910", null);
  const id = randomUUID();
  // No saved code, one that does not exist, and another client's checked one.
  const lines = [product(), product({ decision: randomUUID() }), product({ decision: theirs.decision })];
  await ships.putShipment(A.client, { id, name: "x", lines });
  const s = await get(A.client, id);
  assert.equal(s.checking, 3);
  assert.equal((await ships.listShipments(A.broker)).find((x) => x.id === id).checking, 3);
  const inbox = (await listRows(A.broker, "review")).map((d) => d.description);
  for (const l of lines) assert.ok(inbox.includes(l.description));
});

test("exactly the product and code approved for them before needs no second check", async () => {
  const l = product({ decision: randomUUID(), code: "610990", nat: "61099010" });
  const first = await send(A.client, [l]);
  await resolveRow(A.broker, l.decision, "610990", null);
  assert.equal(progress(await get(A.client, first))[2].state, "now"); // every code settled: the declaration is next
  const again = await get(A.client, await send(A.client, [{ ...l, decision: null }]));
  assert.equal(again.checking, 0);
  const otherNat = await get(A.client, await send(A.client, [{ ...l, decision: null, nat: "61099020" }]));
  assert.equal(otherNat.checking, 1);
});

test("sent once: the same again is fine, a change is refused and leaves nothing behind", async () => {
  const lines = [product({ decision: randomUUID() })];
  const id = await send(A.client, lines);
  assert.equal(await ships.putShipment(A.client, { id, name: "invoice.xlsx", lines }), false);
  const extra = product({ decision: randomUUID() });
  await assert.rejects(ships.putShipment(A.client, { id, name: "x", lines: [extra], rows: [rowOf(extra)] }), denied(409));
  assert.ok(!(await listRows(A.client)).some((d) => d.id === extra.decision));
  assert.equal((await get(A.client, id)).items.length, 1);
});

test("a client's rows carry nothing of how the company works", async () => {
  const l = product({ decision: randomUUID() });
  await send(A.client, [l]);
  await resolveRow(A.broker, l.decision, "610990", "internal note", "61099010", "material");
  const mine = (await listRows(A.client)).find((d) => d.id === l.decision);
  assert.equal(mine.chosen_code, "610990");
  for (const k of ["note", "resolved_by", "resolved_by_name", "confidence", "reason", "model"]) assert.equal(mine[k], null, k);
  assert.deepEqual(mine.candidates, []);
  assert.equal((await listRows(A.admin)).find((d) => d.id === l.decision).note, "internal note");
  assert.ok((await listRows(A.client2)).every((d) => d.user_id === A.client2.id));
  assert.ok(!(await memoryRows(A.client2)).some((m) => m.description === l.description));
});

test("a shipment belongs to the client it is set to, not to whoever sent it", async () => {
  const id = await send(A.client);
  await ships.setClient(A.sales, id, A.client2.id);
  await assert.rejects(get(A.client, id), denied(404));
  assert.equal((await get(A.client2, id)).id, id);
  assert.ok(!(await ships.listShipments(A.client)).some((s) => s.id === id));
  assert.ok(!(await ships.clientProducts(A.client)).some((p) => p.ship?.id === id));
  // Someone who was staff and is now a client keeps none of the company's shipments.
  const staff = await send(A.moved);
  await ships.setClient(A.sales, staff, A.client2.id);
  const moved = { ...A.moved, role: "client" };
  await assert.rejects(get(moved, staff), denied(404));
  assert.deepEqual(await ships.listShipments(moved), []);
});

test("ask and answer: the shipment waits, then goes on", async () => {
  const lines = [product({ decision: randomUUID() }), product({ decision: randomUUID() })];
  const id = await send(A.client, lines);
  await assert.rejects(ships.ask(A.client, id, 0, "?"), denied(403));
  await assert.rejects(ships.ask(A.broker, id, 2, "?"), denied(422));
  await assert.rejects(ships.ask(A.broker, id, 0, "  "), denied(422));
  await ships.ask(A.broker, id, 1, "Арьс уу?");
  let s = await get(A.client, id);
  assert.deepEqual([s.status, asksClient(s).map((x) => [x.kind, x.text, x.about])], ["waiting", [["question", "Арьс уу?", lines[1].description]]]);
  const question = s.needs[0].id;
  for (const stranger of [A.client2, other]) await assert.rejects(ships.answer(stranger, id, question, "x"), denied(404));
  const second = await send(A.client);
  await assert.rejects(ships.answer(A.client, second, question, "x"), denied(404)); // a question of another shipment
  await assert.rejects(ships.markRead(A.client, id, question), denied(403));

  await ships.answer(A.client, id, question, "Хиймэл");
  await assert.rejects(ships.answer(A.client, id, question, "Арьс"), denied(409));
  s = await get(A.broker, id);
  assert.deepEqual([s.status, s.needs, s.answers], ["new", [], 1]);
  await ships.markRead(A.broker, id, question);
  assert.equal((await get(A.broker, id)).answers, 0);
});

test("saying a paper was sent hands it to staff, who confirm it or ask again", async () => {
  const id = await send(A.client);
  await ships.addMessage(A.sales, id, "document", "CMR");
  let s = await get(A.client, id);
  const paper = s.needs[0].id;
  await ships.answer(A.client, id, paper, "Имэйлээр");
  s = await get(A.client, id);
  assert.deepEqual([asksClient(s).length, s.missing, s.status, s.answers], [0, ["CMR"], "waiting", 1]);
  await ships.markRead(A.sales, id, paper); // it did not arrive
  assert.equal(asksClient(await get(A.client, id)).length, 1);
  await ships.answer(A.client, id, paper, "Дахин илгээсэн");
  await ships.setReceived(A.sales, id, paper, true);
  s = await get(A.client, id);
  assert.deepEqual([s.needs, s.answers, s.status], [[], 0, "new"]);
  await assert.rejects(ships.answer(A.client, id, paper, "x"), denied(409));
});

test("from the queue: a question about a saved code, closed when the code is settled", async () => {
  const l = product({ decision: randomUUID() });
  const id = await send(A.client, [l]);
  await assert.rejects(ships.threads(A.client), denied(403));
  await assert.rejects(ships.threads(A.sales), denied(403));
  await assert.rejects(ships.askAbout(A.client, l.decision, "?"), denied(403));
  await assert.rejects(ships.askAbout(other, l.decision, "?"), denied(404));
  await ships.askAbout(A.broker, l.decision, "Юунд хэрэглэх вэ?");
  const t = (await ships.threads(A.broker))[l.decision];
  assert.deepEqual([t.shipId, t.client, t.asked[0].text, t.asked[0].open], [id, true, "Юунд хэрэглэх вэ?", true]);
  assert.equal((await ships.threads(other))[l.decision], undefined);
  await assert.rejects(ships.closeQuestions(A.client, l.decision), denied(403));
  await ships.closeQuestions(A.broker, l.decision);
  assert.deepEqual((await get(A.client, id)).needs, []);
});

test("nobody is asked when a shipment has no client", async () => {
  const id = randomUUID();
  await ships.putShipment(A.broker, { id, name: "own", lines: [product()] });
  await assert.rejects(ships.ask(A.broker, id, null, "?"), denied(422));
});

test("progress: four steps, with the dates that were recorded", async () => {
  const id = await send(A.client);
  const states = async () => progress(await get(A.client, id)).map((x) => x.state).join(" ");
  assert.equal(await states(), "done now next next");
  await ships.setStatus(A.broker, id, "declared");
  await ships.setStatus(A.broker, id, "declared");
  let steps = progress(await get(A.client, id));
  assert.equal(await states(), "done done done now");
  assert.ok(steps[0].at && !steps[1].at && steps[2].at && !steps[3].at);
  await ships.setStatus(A.broker, id, "released");
  steps = progress(await get(A.client, id));
  assert.equal(await states(), "done done done done");
  assert.ok(steps[2].at && steps[3].at);
  assert.ok((await get(A.client, id)).messages.every((m) => m.kind !== "status"));
});

test("a client's history: each product once, with its final code", async () => {
  const l = product({ decision: randomUUID() });
  const id = await send(A.client, [l]);
  const single = product({ decision: randomUUID() });
  await saveRows(A.client, [rowOf(single), rowOf({ ...l, decision: randomUUID() })]);
  await resolveRow(A.broker, l.decision, "610990", null, "61099010", "material");
  const list = await ships.clientProducts(A.client);
  assert.deepEqual(list.filter((p) => p.description === l.description).map((p) => [p.code, p.nat, p.checking, p.ship.id]), [["610990", "61099010", false, id]]);
  assert.deepEqual(list.filter((p) => p.description === single.description).map((p) => [p.checking, p.ship]), [[true, null]]);
});

test("drafts in a shared browser: only one's own, and nobody's push out another's", () => {
  const me = { id: "me", role: "client" };
  assert.ok(isOwn({ owner: "me" }, me));
  assert.ok(!isOwn({ owner: "you" }, me) && !isOwn({}, me) && !isOwn({ owner: "me" }, null));
  assert.ok(isOwn({}, { id: "b", role: "broker" }) && !isOwn({ owner: "me" }, { id: "b", role: "broker" }));
  const entry = (owner, at) => ({ id: `${owner}${at}`, name: "x", at, products: 1, ready: 1, open: 0, packing: null, owner });
  const list = [entry("old", 1), ...Array.from({ length: MAX_SHIPMENTS + 5 }, (_, k) => entry("busy", k + 2))];
  const kept = keep(list, 100);
  assert.equal(kept.length, MAX_SHIPMENTS + 1);
  assert.ok(kept.some((s) => s.owner === "old"));
});
