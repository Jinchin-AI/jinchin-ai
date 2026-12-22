// The declarant's work: whose turn a code is, hand-overs to a senior, whose shipment it is, invoices that join one. Run: npm test.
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
const ships = await import("../src/lib/server/shipments-store.ts");
const { listRows, saveRows } = await import("../src/lib/server/decisions-store.ts");
const { askClient, escalate, historyRows, markSeen, review, sendBack, settle } = await import("../src/lib/server/review.ts");
const { nextStep } = await import("../src/lib/work.ts");

const A = {};
let other;
before(async () => {
  A.admin = await users.createCompany({ company: "A", name: "Админ", email: "admin@a.test", password: "password1" });
  for (const [key, role] of [["senior", "senior"], ["broker", "broker"], ["broker2", "broker"], ["sales", "sales"], ["client", "client"], ["client2", "client"]])
    A[key] = await users.addUser(A.admin.companyId, { name: key, email: `${key}@a.test`, role, password: "password1", ...(role === "client" && { newClient: key }) });
  other = await users.createCompany({ company: "B", name: "B", email: "admin@b.test", password: "password1" });
  // An outsider with every professional right: what stops them is the company, not the role.
  await users.setAccess(other.companyId, other.id, { role: "senior", admin: true });
  other = await users.getUser(other.id);
});

const denied = (status) => (e) => e.status === status;
let n = 0;
const line = (over = {}) => ({ decision: randomUUID(), description: `Product ${++n}`, code: "610910", nat: "61091000", open: false, ...over });
const row = (l, over = {}) => ({ id: l.decision, description: l.description, suggested_code: l.code, chosen_code: l.code, status: "accepted", candidates: [], nat_code: l.nat, confidence: 0.6, ...over });
/** A client's shipment with `k` products to check. */
async function sent(k = 1, who = A.client) {
  const lines = Array.from({ length: k }, () => line());
  const id = randomUUID();
  await ships.putShipment(who, { id, name: `ship ${id.slice(0, 4)}`, lines, rows: lines.map((l) => row(l)) });
  return { id, codes: lines.map((l) => l.decision) };
}
const find = async (who, id) => (await review(who)).items.find((x) => x.decision.id === id);
const of = async (id, who = A.admin) => (await ships.listShipments(who)).find((s) => s.id === id);

test("hand up, hand back, settle: whose turn it is, and what was said", async () => {
  const { id, codes: [code] } = await sent();
  assert.equal((await find(A.broker, code)).holder, "broker");
  await assert.rejects(escalate(A.broker, code, { text: "x" }), denied(422));
  await assert.rejects(escalate(A.broker, code, { reason: "other", text: "  " }), denied(422));
  await assert.rejects(sendBack(A.senior, code, { text: "x" }), denied(409)); // nobody asked
  await escalate(A.broker, code, { reason: "between", text: "Арьс эсэх нь эргэлзээтэй" });
  assert.deepEqual([(await find(A.broker, code)).holder, (await of(id)).withSenior, (await of(id)).toCheck], ["senior", 1, 0]);
  await assert.rejects(settle(A.broker, code, "610910", null, null), denied(403));
  await escalate(A.broker, code, { reason: "between", text: "Зураг байгаа" }); // the same declarant may add to it

  await sendBack(A.senior, code, { text: "Материалыг нь лавла" });
  const back = await find(A.broker, code);
  assert.deepEqual([back.holder, back.talk.map((t) => t.kind), back.talk.at(-1).text, back.talk.at(-1).by], ["broker", ["escalate", "escalate", "return"], "Материалыг нь лавла", "senior"]);
  assert.equal(nextStep(await of(id)).button, "Үзэх");
  await settle(A.broker, code, "610910", null, null);
  assert.equal((await of(id)).seniorSaid, 0);
  await assert.rejects(escalate(A.broker, code, { reason: "between", text: "x" }), denied(409));
});

test("a senior's decision reaches the declarant who asked, once", async () => {
  const { id, codes: [code] } = await sent();
  await escalate(A.broker, code, { reason: "between", text: "?" });
  await settle(A.senior, code, "610990", "Нэхмэл", "61099010", "material");
  const { answered } = await review(A.broker);
  assert.deepEqual(answered.filter((x) => x.decision.id === code).map((x) => [x.decision.chosen_code, x.talk.at(-1).text]), [["610990", "Материал, найрлага өөр. Нэхмэл"]]);
  assert.ok(!(await review(A.broker2)).answered.some((x) => x.decision.id === code));
  await assert.rejects(markSeen(A.broker2, code), denied(404));
  assert.equal((await of(id)).seniorSaid, 1);
  await markSeen(A.broker, code);
  assert.ok(!(await review(A.broker)).answered.some((x) => x.decision.id === code));
  assert.equal((await of(id)).seniorSaid, 0);
});

test("a declarant's own code goes to a senior, and can come back to them", async () => {
  const l = line();
  await saveRows(A.broker, [row(l, { status: "review" })]);
  assert.equal((await find(A.broker, l.decision)).holder, "senior");
  assert.equal(await find(A.broker2, l.decision), undefined);
  await assert.rejects(settle(A.broker, l.decision, "610910", null, null), denied(403));
  await sendBack(A.senior, l.decision, { text: "Өөрөө шийд" });
  await settle(A.broker, l.decision, "610910", null, null);
});

test("the first to act on a free shipment takes it; a colleague can read but not work on it", async () => {
  const { id, codes } = await sent(2);
  assert.ok(await find(A.broker2, codes[0]));
  await settle(A.broker, codes[0], "610910", null, null);
  assert.equal((await of(id)).assignedTo, A.broker.id);
  assert.equal(await find(A.broker2, codes[1]), undefined);
  assert.equal((await ships.getShipment(A.broker2, id)).id, id);
  const no = denied(403);
  await assert.rejects(settle(A.broker2, codes[1], "610910", null, null), no);
  await assert.rejects(escalate(A.broker2, codes[1], { reason: "between", text: "x" }), no);
  await assert.rejects(askClient(A.broker2, codes[1], "x"), no);
  await assert.rejects(ships.ask(A.broker2, id, null, "x"), no);
  await assert.rejects(ships.setStatus(A.broker2, id, "declared"), no);
  await assert.rejects(ships.addMessage(A.broker2, id, "document", "CMR"), no);
  await assert.rejects(ships.assignTo(A.broker2, id, A.broker2.id), no);
  assert.equal((await listRows(A.admin)).find((d) => d.id === codes[1]).status, "review"); // nothing happened
  await ships.setStatus(A.sales, id, "checking"); // a coordinator still may
  await ships.assignTo(A.senior, id, A.broker2.id);
  await settle(A.broker2, codes[1], "610910", null, null);
  const did = (await ships.getShipment(A.admin, id)).activity.map((a) => a.what);
  assert.deepEqual(did, ["Мэдүүлэгч", "Төлөв", "Мэдүүлэгч", "Ачаа бүртгэсэн"]);
});

test("reviewing is for staff who check codes, inside their company", async () => {
  const { id, codes: [code] } = await sent();
  for (const who of [A.client, A.sales]) {
    await assert.rejects(review(who), denied(403));
    for (const act of [escalate, sendBack]) await assert.rejects(act(who, code, { reason: "use", text: "x" }), denied(403));
    await assert.rejects(settle(who, code, "610910", null, null), denied(403));
    await assert.rejects(ships.shipmentChoices(who), denied(403));
  }
  await assert.rejects(historyRows(A.client), denied(403));
  assert.ok(!(await review(other)).items.some((x) => x.decision.id === code));
  await assert.rejects(settle(other, code, "610910", null, null), denied(404));
  await assert.rejects(sendBack(other, code, { text: "x" }), denied(404));
  await assert.rejects(escalate(A.senior, code, { reason: "between", text: "x" }), denied(403));
  // A client learns nothing of what was said inside.
  await escalate(A.broker, code, { reason: "between", text: "secret doubt" });
  const seen = JSON.stringify([await ships.getShipment(A.client, id), await ships.listShipments(A.client), await listRows(A.client)]);
  assert.ok(!seen.includes("secret doubt") && !seen.includes('"senior"'));
  assert.equal((await of(id, A.client)).checking, 1);
});

test("an invoice joins a shipment, and saving it again changes only its own lines", async () => {
  const { id } = await sent(2);
  const lines = [line({ code: "420221", nat: "42022100" })];
  await saveRows(A.broker, lines.map((l) => row(l)));
  const invoice = randomUUID();
  const put = (who, over = {}) => ships.putShipment(who, { id: invoice, name: "second.xlsx", lines, into: id, ...over });
  await assert.rejects(put(A.client), denied(403));
  await assert.rejects(put(A.sales), denied(403));
  await assert.rejects(put(other), denied(404));
  assert.equal(await put(A.broker), true);
  let s = await ships.getShipment(A.client, id);
  assert.deepEqual(s.items.map((i) => [i.code, i.checking, i.invoice]), [["610910", true, undefined], ["610910", true, undefined], ["420221", false, "second.xlsx"]]);
  assert.equal(s.assignedTo, A.broker.id);
  assert.equal(await put(A.broker, { lines: [{ ...lines[0], decision: null, code: "420222", nat: null }] }), false);
  s = await ships.getShipment(A.client, id);
  assert.deepEqual([s.items.length, s.items[2].code], [3, "420222"]);
  await assert.rejects(put(A.broker, { lines: [line(), line()] }), denied(422));
  await assert.rejects(put(A.broker2), denied(403));
  await ships.setStatus(A.broker, id, "declared");
  await assert.rejects(put(A.broker, { id: randomUUID() }), denied(409));
});

test("a new invoice can be for a client, who then sees it", async () => {
  const id = randomUUID();
  const one = line();
  const put = (over) => ships.putShipment(A.broker, { id, name: "x", lines: [one], ...over });
  await assert.rejects(put({ clientId: A.broker2.id }), denied(422));
  await assert.rejects(put({ clientId: other.id }), denied(422));
  await put({ clientId: A.client2.id });
  assert.equal((await ships.getShipment(A.client2, id)).id, id);
  await put({}); // nothing said about the client: it stays
  assert.equal((await of(id)).clientId, A.client2.id);
  await assert.rejects(put({ into: (await sent()).id }), denied(409));
  // A client cannot say whose goods they are.
  const own = randomUUID();
  await ships.putShipment(A.client, { id: own, name: "y", lines: [line()], clientId: A.client2.id });
  assert.equal((await of(own)).clientId, A.client.id);
});

test("the next step: news first, then codes, then waiting, then the declaration", () => {
  const s = (over) => nextStep({ id: "x", status: "checking", products: 3, checking: 0, toCheck: 0, withSenior: 0, seniorSaid: 0, answers: 0, unanswered: null, needs: [], ...over });
  const need = { id: "n", kind: "question", text: "?", about: null, told: false };
  assert.match(s({ seniorSaid: 1, toCheck: 1, checking: 1 }).label, /Ахлахын хариу/);
  assert.match(s({ answers: 1, toCheck: 1, checking: 1 }).label, /шинэ хариу/);
  assert.match(s({ toCheck: 2, checking: 2, needs: [need] }).label, /2 барааны код/);
  assert.deepEqual([s({ needs: [need], status: "waiting" }).turn, s({ withSenior: 1, checking: 1 }).turn, s({ status: "declared" }).turn, s({ status: "released" }).turn], ["wait", "wait", "wait", "done"]);
  assert.match(s({ checking: 1 }).label, /шийдэгдээгүй/);
  assert.equal(s({}).label, "Мэдүүлэг бүрдүүлэх");
});

test("history says whose turn an open code is", async () => {
  const { id, codes } = await sent(3);
  await escalate(A.broker, codes[0], { reason: "between", text: "?" });
  await settle(A.broker, codes[1], "610990", null, "61099010", "material");
  const rows = new Map((await historyRows(A.broker)).map((r) => [r.id, r]));
  assert.deepEqual(codes.map((c) => rows.get(c).state), ["senior", "done", "broker"]);
  assert.deepEqual([rows.get(codes[1]).ai, rows.get(codes[1]).nat, rows.get(codes[1]).ship.id, rows.get(codes[2]).ai], ["610910", "61099010", id, null]);
});

const { riskOf } = await import("../src/lib/server/risk.ts");
const { byPriority } = await import("../src/lib/priority.ts");
const { agreement, correctionReasons } = await import("../src/lib/stats.ts");
const { recentFacts } = await import("../src/lib/server/decisions-store.ts");

test("a senior sees why it came and what is not known; unknown words are not kept", async () => {
  const { codes: [code] } = await sent();
  await escalate(A.broker, code, { reason: "material", missing: ["photo", "photo", "material", "nonsense"], text: "" });
  const t = (await find(A.senior, code)).talk.at(-1);
  assert.deepEqual([t.reason, t.missing, t.text], ["material", ["photo", "material"], ""]);
  assert.ok((await find(A.senior, code)).risk.why.includes("Барааны мэдээлэл дутуу"));
  await sendBack(A.senior, code, { text: "Зураг ав", missing: ["photo"] });
  assert.deepEqual((await find(A.broker, code)).talk.at(-1).missing, ["photo"]);
});

test("a declarant's open code from an invoice goes up with its reason, once", async () => {
  const l = line();
  const r = row(l, { status: "review", why: "use" });
  await saveRows(A.broker, [r]);
  await saveRows(A.broker, [r]);
  assert.deepEqual((await find(A.senior, l.decision)).talk.map((t) => [t.kind, t.reason]), [["escalate", "use"]]);
});

test("a correction needs a reason and keeps what was sent; approving as sent needs none", async () => {
  const { id, codes } = await sent(4);
  const go = (i, code, note, nat, why) => settle(A.broker, codes[i], code, note, nat, why);
  await assert.rejects(go(0, "610990", null, "61099010"), denied(422));
  await assert.rejects(go(0, "610990", null, "61099010", "nonsense"), denied(422));
  await assert.rejects(go(0, "610990", null, "61099010", "other"), denied(422)); // «Бусад» says what in the note
  const fixed = await go(0, "610990", null, "61099010", "material");
  assert.deepEqual([fixed.changed_from, fixed.change_reason], ["61091000", "material"]);
  const kept = await go(1, "610910", null, null, "material");
  assert.deepEqual([kept.changed_from, kept.change_reason, kept.nat_code], [null, null, "61091000"]);
  assert.ok(correctionReasons(await recentFacts(A.senior)).find((r) => r.why === "material").n >= 1);
  assert.deepEqual((await historyRows(A.broker)).filter((r) => r.id === codes[0]).map((r) => [r.from, r.why]), [["61091000", "material"]]);
  // The client learns the final code, not that it was corrected or why.
  const own = (await listRows(A.client)).find((r) => r.id === codes[0]);
  assert.deepEqual([own.chosen_code, own.nat_code, own.changed_from, own.change_reason], ["610990", "61099010", null, null]);
  assert.equal((await ships.getShipment(A.client, id)).items[0].nat, "61099010");
});

test("6 and 8 digits always belong together", async () => {
  const wrong = [line({ nat: "42022100" }), line({ code: "610990", nat: "61099099" }), line({ nat: null })];
  await saveRows(A.broker, wrong.map((l) => row(l)));
  const saved = new Map((await listRows(A.admin)).map((d) => [d.id, d.nat_code]));
  // Under another 6 digits, or not in the tariff: not kept. The only one there is: filled in.
  assert.deepEqual(wrong.map((l) => saved.get(l.decision)), ["61091000", null, "61091000"]);
  const { codes: [code] } = await sent();
  await assert.rejects(settle(A.broker, code, "610990", null, "61099099", "material"), denied(422));
  await assert.rejects(settle(A.broker, code, "610990", null, null, "material"), denied(422));
  await assert.rejects(settle(A.broker, code, "999999", null, null, "material"), denied(422));
  await assert.rejects(settle(A.broker, code, "610910", null, "61099010"), denied(422));
});

test("risk is counted from rules, apart from similarity and the AI's confidence", () => {
  const c = (hs6, similarity) => ({ rank: 1, hs6, text: "", similarity });
  const d = (over) => ({ suggested_code: "610910", chosen_code: "610910", nat_code: "61091000", confidence: 0.95, candidates: [c("610910", 0.9), c("610510", 0.6)], ...over });
  assert.deepEqual(riskOf(d()), { level: "low", why: [] });
  assert.equal(riskOf(d({ confidence: 0.6 })).level, "medium");
  assert.equal(riskOf(d({ confidence: 0.4 })).level, "high");
  assert.equal(riskOf(d({ confidence: null })).level, "medium");
  // A very similar name in another heading is a risk however sure the AI is; a low similarity alone is not.
  assert.equal(riskOf(d({ candidates: [c("610910", 0.9), c("610510", 0.89)] })).level, "medium");
  assert.equal(riskOf(d({ candidates: [c("610910", 0.2)] })).level, "low");
  assert.equal(riskOf(d({ confidence: 0.6, chosen_code: "610990", nat_code: null }), ["material"]).level, "high");
});

test("the riskiest comes first, then the longest waiting; what waits for the client comes last", () => {
  const x = (id, level, since, open = false) => ({ id, risk: { level, why: [] }, since, ship: { asked: [{ open }] } });
  const list = [x("client", "high", "2026-01-01", true), x("low", "low", "2026-01-01"), x("new", "high", "2026-01-03"), x("old", "high", "2026-01-02"), x("mid", "medium", "2026-01-01")];
  assert.deepEqual(list.toSorted(byPriority).map((i) => i.id), ["old", "new", "mid", "low", "client"]);
  assert.equal(agreement([]).share, null);
});
