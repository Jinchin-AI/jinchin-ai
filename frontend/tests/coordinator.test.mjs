// The coordinator's work: customers, quotes that become shipments, deadlines, papers, and what the role may not do. In-memory database.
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
const quotes = await import("../src/lib/server/quotes-store.ts");
const customers = await import("../src/lib/server/customers-store.ts");
const { listRows, resolveRow } = await import("../src/lib/server/decisions-store.ts");
const { review } = await import("../src/lib/server/review.ts");
const { invited } = await import("../src/lib/server/invite.ts");
const { daysLeft, dueState, dueText, isDay, addDays } = await import("../src/lib/due.ts");
const { checklist, paperKey } = await import("../src/lib/papers.ts");
const { declarantsOf, tasksOf } = await import("../src/lib/coordinate.ts");
const { statusesFor } = await import("../src/lib/shipment.ts");
const { ubDay } = await import("../src/lib/when.ts");

const A = {};
const B = {};
before(async () => {
  A.admin = await users.createCompany({ company: "A", name: "Админ", email: "admin@a.test", password: "password1" });
  for (const [key, role] of [["senior", "senior"], ["broker", "broker"], ["sales", "sales"], ["sales2", "sales"], ["client", "client"], ["client2", "client"]])
    A[key] = await users.addUser(A.admin.companyId, { name: key, email: `${key}@a.test`, role, password: "password1", ...(role === "client" && { newClient: key }) });
  B.admin = await users.createCompany({ company: "B", name: "B", email: "admin@b.test", password: "password1" });
  B.sales = await users.addUser(B.admin.companyId, { name: "b", email: "sales@b.test", role: "sales", password: "password1" });
});
const denied = (status) => (e) => e.status === status;
const refused = (e) => e instanceof users.UserError;
const today = ubDay(Date.now());

const line = (over = {}) => ({ decision: null, description: `Shirt ${randomUUID()}`, code: "610910", nat: "61091000", open: true, ...over });
async function ship(actor = A.client, lines = [line()]) {
  const id = randomUUID();
  await ships.putShipment(actor, { id, name: "invoice.xlsx", lines });
  return id;
}
const seen = (id, who = A.sales) => ships.getShipment(who, id);
const paper = async (id, key) => (await seen(id)).papers.find((p) => p.key === key);

const ai = (code) => ({ description: "x", code, code_text: "", reason: "Хөвөн", gir_rule: null, confidence: 0.9, needs_review: false, decided_by: "agent", candidates: [{ rank: 1, hs6: code, text: "", similarity: 0.8 }] });
function draft(over = {}, sheet = {}) {
  const name = `Cotton shirt ${randomUUID()}`;
  return {
    id: randomUUID(), number: "ҮС-20261222-ABCD", version: null, clientId: A.client.id, clientName: "", days: 7,
    input: { lines: [{ id: 1, name, qty: "10", price: "5", origin: "CN" }], currency: "USD", freight: "", fee: "1000", certificate: false, results: { [name.toLowerCase()]: ai("610910") }, picks: {} },
    sheet: { lines: [{ name, qty: "10", unit: "PCS", price: "5", code: "610910", nat: "61091000", check: false, flags: [], value: 100, duty: 5, vat: 10, other: 0, total: 15, gap: null }], currency: "USD", fee: 9, saves: 0, fxDate: today, ...sheet },
    ...over,
  };
}
async function accepted(over) {
  const d = draft(over);
  await quotes.saveQuote(A.sales, d);
  await quotes.setQuoteStatus(A.sales, d.id, "sent");
  await quotes.setQuoteStatus(A.sales, d.id, "accepted");
  return d;
}

test("a coordinator registers customers, and only customers", async () => {
  const c = await customers.addCustomer(A.sales, { name: "Номин", email: "nomin@x.test", role: "admin", contact: "Бат", phone: "9911-2233", regNo: "1234567", note: "VIP" });
  assert.equal((await users.getUser(c.id)).role, "client");
  const got = await customers.getCustomer(A.sales, c.id);
  assert.deepEqual([got.contact, got.phone, got.regNo, got.note, got.joined], ["Бат", "9911-2233", "1234567", "VIP", false]);
  await assert.rejects(customers.addCustomer(A.sales, { name: "Хоёр дахь", email: "two@x.test", regNo: "1234567" }), refused);
  assert.equal(await users.findActiveUser("two@x.test"), null); // refused before anything was saved
  await assert.rejects(customers.addCustomer(A.sales, { name: "X", email: "three@x.test", phone: "утас" }), refused);
  await assert.rejects(customers.addCustomer(A.sales, { name: "X", email: "nomin@x.test" }), refused);
  // The same number may be a customer of another company.
  await customers.addCustomer(B.sales, { name: "Номин", email: "nomin@b.test", regNo: "1234567" });
  assert.equal(await customers.getCustomer(B.sales, c.id), null);
  await assert.rejects(customers.updateCustomer(B.sales, c.id, { name: "Булаасан" }), refused);
  await customers.updateCustomer(A.sales, c.id, { name: "Номин ХХК", regNo: "1234567" });
  assert.equal((await customers.getCustomer(A.sales, c.id)).name, "Номин ХХК");
  for (const who of [A.senior, A.broker, A.client]) {
    await assert.rejects(customers.listCustomers(who), refused);
    await assert.rejects(customers.addCustomer(who, { name: "X", email: `${randomUUID()}@x.test` }), refused);
  }
  // Staff cannot be edited as if they were a customer.
  await assert.rejects(customers.updateCustomer(A.sales, A.admin.id, { name: "X" }), refused);
});

test("an invitation can be made again only until the account is theirs", async () => {
  const c = await customers.addCustomer(A.sales, { name: "Шинэ", email: "new@x.test" });
  const again = await customers.inviteCustomer(A.sales, c.id);
  assert.equal((await invited(again.invite)).id, c.id);
  await users.setPassword(A.admin.companyId, c.id, "password2"); // they used it, as accepting an invitation does
  await users.recordLogin(c.id);
  assert.equal(await invited(again.invite), null);
  await assert.rejects(customers.inviteCustomer(A.sales, c.id), refused);
  await assert.rejects(customers.inviteCustomer(A.sales, A.admin.id), refused);
});

test("a quote is kept, opened again and changed only while it is a draft", async () => {
  const d = draft();
  const { version } = await quotes.saveQuote(A.sales, d);
  const got = await quotes.getQuote(A.sales, d.id);
  assert.deepEqual([got.status, got.clientName, got.total, got.sheet.fee, got.input.lines[0].qty], ["draft", "client", 1115, 1000, "10"]);
  await assert.rejects(quotes.saveQuote(A.sales, { ...d, version: "2020-01-01T00:00:00.000Z" }), denied(409)); // opened before someone else's change
  await quotes.saveQuote(A.sales, { ...d, version, days: 14 });
  await quotes.setQuoteStatus(A.sales, d.id, "sent");
  const sent = await quotes.getQuote(A.sales, d.id);
  assert.deepEqual([sent.issuedOn, sent.validUntil], [today, addDays(today, 14)]);
  await assert.rejects(quotes.saveQuote(A.sales, { ...d, version: sent.updatedAt }), denied(409));
  await assert.rejects(quotes.removeDraft(A.sales, d.id), denied(409));
  const gone = draft();
  await quotes.saveQuote(A.sales, gone);
  await quotes.removeDraft(A.sales, gone.id);
  await assert.rejects(quotes.getQuote(A.sales, gone.id), denied(404));
});

test("a quote goes out only complete, and with a customer", async () => {
  const nobody = draft({ clientId: null });
  await quotes.saveQuote(A.sales, nobody);
  await assert.rejects(quotes.setQuoteStatus(A.sales, nobody.id, "sent"), denied(422));
  const d = draft();
  await quotes.saveQuote(A.sales, { ...d, sheet: { ...d.sheet, lines: [{ ...d.sheet.lines[0], total: null }] } });
  await assert.rejects(quotes.setQuoteStatus(A.sales, d.id, "sent"), denied(422));
  await assert.rejects(quotes.setQuoteStatus(A.sales, d.id, "accepted"), denied(422));
  await assert.rejects(quotes.saveQuote(A.sales, draft({ clientId: A.broker.id })), denied(422));
  await assert.rejects(quotes.saveQuote(A.sales, draft({}, { lines: [{ name: "x", code: "610910", value: -5 }] })), denied(422));
});

test("who reads and changes quotes: never a client or another company; a declarant only changes their own", async () => {
  const d = draft();
  await quotes.saveQuote(A.sales, d);
  assert.ok((await quotes.listQuotes(A.broker)).some((q) => q.id === d.id));
  for (const act of [() => quotes.saveQuote(A.broker, d), () => quotes.setQuoteStatus(A.broker, d.id, "sent"), () => quotes.removeDraft(A.broker, d.id)]) await assert.rejects(act(), denied(403));
  await quotes.setQuoteStatus(A.sales2, d.id, "sent"); // a colleague's, by another coordinator
  await assert.rejects(quotes.listQuotes(A.client), denied(403));
  await assert.rejects(quotes.getQuote(A.client, d.id), denied(403));
  await assert.rejects(quotes.getQuote(B.sales, d.id), denied(404));
  await assert.rejects(quotes.saveQuote(B.sales, { ...d, clientId: null }), denied(403));
  const own = draft({ clientId: null, clientName: "Гудамжны хүн" });
  await quotes.saveQuote(A.broker, own);
  await quotes.setQuoteStatus(A.broker, own.id, "sent");
});

test("an accepted quote becomes one shipment, its codes checked by a declarant and its prices left behind", async () => {
  const d = await accepted();
  const due = addDays(today, 5);
  await assert.rejects(quotes.convertQuote(A.broker, d.id, {}), denied(403));
  const [one, two] = [await quotes.convertQuote(A.sales, d.id, { declarant: A.broker.id, due }), await quotes.convertQuote(A.sales, d.id, {})];
  assert.equal(one.shipment, two.shipment);
  const s = await seen(one.shipment);
  assert.deepEqual([s.clientId, s.assignedTo, s.due, s.checking, s.toCheck], [A.client.id, A.broker.id, due, 1, 1]);
  assert.equal(s.papers.find((p) => p.key === "invoice").state, "none"); // a quote is no invoice
  assert.ok(!/"(price|value|total|fee)"/.test(JSON.stringify(s)));
  assert.deepEqual(await quotes.quoteOf(A.broker, s.id), { id: d.id, number: d.number });
  assert.equal(await quotes.quoteOf(A.client, s.id), null);
  // The declarant sees why the AI chose the code, and settles it.
  const item = (await review(A.broker)).items.find((x) => x.decision.description === d.input.lines[0].name);
  assert.deepEqual([item.holder, item.decision.confidence, item.decision.reason], ["broker", 0.9, "Хөвөн"]);
  await resolveRow(A.broker, item.decision.id, "610910", null);
  assert.equal((await seen(s.id)).checking, 0);
  await assert.rejects(quotes.setQuoteStatus(A.sales, d.id, "declined"), denied(409));
});

test("a shipment needs an accepted quote and a registered customer", async () => {
  const d = draft();
  await quotes.saveQuote(A.sales, d);
  await quotes.setQuoteStatus(A.sales, d.id, "sent");
  await assert.rejects(quotes.convertQuote(A.sales, d.id, {}), denied(409));
  const typed = await accepted({ clientId: null, clientName: "Бүртгэлгүй" });
  await assert.rejects(quotes.convertQuote(A.sales, typed.id, {}), denied(422));
  await assert.rejects(quotes.convertQuote(A.sales, typed.id, { clientId: A.broker.id }), denied(422));
  await assert.rejects(quotes.convertQuote(A.sales, typed.id, { clientId: A.client2.id, declarant: A.sales.id }), denied(422));
  assert.ok(!(await ships.listShipments(A.sales)).some((s) => s.id === typed.id)); // nothing half made
  await quotes.convertQuote(A.sales, typed.id, { clientId: A.client2.id });
  assert.equal((await seen(typed.id)).clientName, "client2");
});

test("deadlines: set by those who assign, never shown to the client", async () => {
  const id = await ship();
  await ships.setDue(A.sales, id, addDays(today, -1));
  assert.equal((await seen(id, A.broker)).due, addDays(today, -1));
  assert.deepEqual([(await seen(id, A.client)).due, (await seen(id, A.client)).papers], [null, []]);
  for (const who of [A.broker, A.client]) await assert.rejects(ships.setDue(who, id, today), denied(403));
  await assert.rejects(ships.setDue(B.sales, id, today), denied(404));
  await assert.rejects(ships.setDue(A.sales, id, "2026-02-30"), denied(422));
  await ships.setDue(A.sales, id, null);
  assert.equal((await seen(id)).due, null);
});

test("days are counted in Ulaanbaatar", () => {
  const night = Date.parse("2026-12-22T17:00:00Z"); // already the 23rd there
  assert.deepEqual([daysLeft("2026-12-23", night), daysLeft("2026-12-22", night)], [0, -1]);
  assert.deepEqual([dueText("2026-12-22", night), dueText("2026-12-23", night), dueText("2026-12-24", night)], ["1 өдөр хэтэрсэн", "Өнөөдөр дуусна", "Маргааш дуусна"]);
  const at = (due, status = "new") => dueState({ due, status }, night);
  assert.deepEqual([at("2026-12-22"), at("2026-12-25"), at("2026-12-26"), at("2026-12-22", "released"), at(null)], ["late", "soon", "ok", null, null]);
  assert.ok(isDay("2028-02-29") && !isDay("2026-02-29") && !isDay("22.12.2026"));
});

test("the paper checklist: asked, told, received, not needed", async () => {
  const id = await ship();
  assert.deepEqual((await seen(id)).papers.filter((p) => p.state !== "none").map((p) => [p.key, p.state]), [["invoice", "in"]]);
  assert.equal(await ships.askPapers(A.sales, id, ["packing", "origin"]), 2);
  assert.equal(await ships.askPapers(A.sales, id, ["packing"]), 0); // not twice
  await assert.rejects(ships.addMessage(A.sales, id, "document", "Packing list"), denied(409)); // the same paper by another name
  const p = await paper(id, "packing");
  assert.equal(p.state, "asked");
  assert.equal((await seen(id, A.client)).needs.length, 2);
  await ships.answer(A.client, id, p.messageId, "Имэйлээр");
  assert.equal((await paper(id, "packing")).state, "told");
  await ships.setReceived(A.sales, id, p.messageId, true);
  assert.equal((await paper(id, "packing")).state, "in");
  // Not needed after all: the client is no longer asked, and it does not read as received.
  await ships.setPaper(A.sales, id, "origin", "off");
  assert.equal((await paper(id, "origin")).state, "off");
  const theirs = await seen(id, A.client);
  assert.deepEqual([theirs.needs.length, theirs.messages.filter((m) => m.kind === "document").length], [0, 1]);
  await ships.setPaper(A.sales, id, "origin", "none");
  assert.equal((await paper(id, "origin")).state, "none");
  await ships.askPapers(A.sales, id, ["origin"]);
  assert.equal((await paper(id, "origin")).state, "asked");
  await assert.rejects(ships.setPaper(A.client, id, "contract", "in"), denied(403));
  await assert.rejects(ships.setPaper(A.sales, id, "nonsense", "in"), denied(422));
  await assert.rejects(ships.askPapers(A.sales, await ship(A.broker), ["contract"]), denied(422)); // nobody to ask
});

test("a request by free text counts as the paper it names", () => {
  assert.deepEqual(["CMR", " packing  LIST ", "Гарал үүслийн гэрчилгээ", "Чанарын гэрчилгээ"].map(paperKey), ["transport", "packing", "origin", null]);
  const [list] = [checklist({}, [{ id: "1", text: "CMR", done: false, told: false }])];
  assert.equal(list.find((p) => p.key === "transport").state, "asked");
});

test("a coordinator does not declare to customs, approve codes or close a declarant's question", async () => {
  const id = await ship();
  for (const to of ["declared", "released"]) await assert.rejects(ships.setStatus(A.sales, id, to), denied(403));
  await ships.setStatus(A.sales, id, "checking");
  await ships.ask(A.broker, id, 0, "Хөвөн үү?");
  await ships.ask(A.sales, id, null, "Хэзээ ирэх вэ?");
  await ships.ask(A.sales, id, 0, "Хэдэн ширхэг вэ?");
  const q = Object.fromEntries((await seen(id)).messages.filter((m) => m.kind === "question").map((m) => [m.text, m.id]));
  await ships.answer(A.client, id, q["Хөвөн үү?"], "Тийм");
  await ships.answer(A.client, id, q["Хэзээ ирэх вэ?"], "Маргааш");
  assert.deepEqual([(await seen(id)).answers, (await seen(id)).shipAnswers], [2, 1]);
  await assert.rejects(ships.markRead(A.sales, id, q["Хөвөн үү?"]), denied(403));
  await assert.rejects(ships.setReceived(A.sales, id, q["Хөвөн үү?"], true), denied(403));
  await ships.markRead(A.sales, id, q["Хэзээ ирэх вэ?"]);
  await ships.setReceived(A.sales, id, q["Хэдэн ширхэг вэ?"], true); // their own question
  await ships.markRead(A.broker, id, q["Хөвөн үү?"]);
  await assert.rejects(resolveRow(A.sales, (await listRows(A.admin))[0].id, "610910", null), denied(403));
  await assert.rejects(review(A.sales), denied(403));
  await ships.setStatus(A.broker, id, "declared");
  await assert.rejects(ships.setStatus(A.sales, id, "checking"), denied(403));
  await ships.setStatus(A.sales, id, "released");
  assert.deepEqual([statusesFor("client", "new"), statusesFor("sales", "released"), statusesFor("broker", "new").length], [[], ["released"], 5]);
});

test("the work list: one row per shipment or quote, the most pressing first, nothing that waits for others", async () => {
  const now = Date.parse("2026-12-22T04:00:00Z");
  const papers = (state) => checklist({}, []).map((p) => ({ ...p, state }));
  const s = (id, over = {}) => ({ id, name: id, status: "checking", clientId: "c", clientName: "C", assignedTo: "b", due: "2027-01-20", papers: papers("in"), needs: [], shipAnswers: 0, unanswered: null, updatedAt: "2026-12-20T00:00:00Z", ...over });
  const x = (id, over = {}) => ({ id, number: id, status: "sent", clientName: "C", validUntil: "2026-12-30", shipmentId: null, updatedAt: "2026-12-20T00:00:00Z", ...over });
  const asked = (at, told = false) => ({ id: "n", kind: "document", text: "CMR", about: null, told, at });
  const tasks = tasksOf(
    [
      s("quiet"), s("papers", { papers: papers("none") }), s("late", { due: "2026-12-20", assignedTo: null }), s("reply", { unanswered: "Сайн уу" }), s("free", { assignedTo: null }),
      s("slow", { needs: [asked("2026-12-10T00:00:00Z")] }), s("asked", { needs: [asked("2026-12-21T00:00:00Z")] }), s("released", { status: "released", due: "2026-01-01", assignedTo: null }), s("declared", { status: "declared", papers: papers("none"), due: null }),
    ],
    [x("open"), x("expired", { validUntil: "2026-12-21" }), x("yes", { status: "accepted" }), x("made", { status: "accepted", shipmentId: "1" }), x("no", { status: "declined" }), x("draft", { status: "draft", validUntil: null })],
    now,
  );
  assert.deepEqual(tasks.slice(0, 3).map((t) => t.name), ["late", "reply", "free"]);
  assert.deepEqual(new Set(tasks.slice(3).map((t) => t.name)), new Set(["papers", "slow", "expired", "yes", "draft"]));
  // No deadline yet is the least of it: a paper that came is checked first.
  const [t] = tasksOf([s("x", { due: null, papers: papers("told") })], [], now);
  assert.deepEqual(t.todos.map((d) => d.kind), ["papers", "setup"]);
  assert.deepEqual(tasks[0].todos.map((t) => t.kind), ["late", "setup"]);
});

test("declarants to choose from: active ones who approve codes, the freest first", () => {
  const u = (id, role, active = true) => ({ id, name: id, role, active });
  const list = declarantsOf([u("busy", "broker"), u("free", "broker"), u("senior", "senior"), u("sales", "sales"), u("client", "client"), u("left", "broker", false)], [{ assignedTo: "busy", status: "new" }, { assignedTo: "free", status: "released" }]);
  assert.deepEqual(list, [{ id: "free", name: "free", open: 0 }, { id: "busy", name: "busy", open: 1 }, { id: "senior", name: "senior", open: 0 }]);
});
