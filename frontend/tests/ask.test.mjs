import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

registerHooks({
  resolve: (spec, ctx, next) => next(ctx.parentURL?.includes("/src/") && !ctx.parentURL.includes("/node_modules/") && /^\.\.?\//.test(spec) && !/\.\w+$/.test(spec) ? `${spec}.ts` : spec, ctx),
});
const { askOf, askQueue, forkRoot, nextAsk, tally } = await import("../src/lib/ask.ts");
const { newRow, pickNat } = await import("../src/lib/rows.ts");
const { maskReply } = await import("../src/lib/reply.ts");
const { openQuestions } = await import("../src/lib/supplier-letter.ts");

const nat = (code, mn = code) => ({ code, mn, en: mn, tax_types: [], pref_countries: [], measure: null, gaali_id: null, lab_required: false, gs_required: false, gs_license: false });
const PIPE = [nat("73063000")];
function result(over = {}) {
  const nat_codes = over.nat_codes ?? PIPE;
  return {
    description: "steel pipe", code: "730630", code_text: "Pipe", reason: "", gir_rule: null, confidence: 0.95, needs_review: false,
    decided_by: "agent", search_top: "730630", clarifying_question: null, quick_replies: [],
    candidates: [{ rank: 1, hs6: "730630", text: "Pipe", nat_codes, similarity: 0.9 }, { rank: 2, hs6: "730439", text: "Seamless", nat_codes: [nat("73043900")], similarity: 0.8 }],
    ...over,
    nat_codes,
  };
}

test("a ready row asks nothing; the AI's question comes as a fact with its answers", () => {
  assert.equal(askOf(newRow(result())), null);
  const ask = askOf(newRow(result({ clarifying_question: "Гагнаастай юу?", quick_replies: ["Тийм", "Үгүй"] })));
  assert.deepEqual([ask.kind, ask.title, ask.options], ["fact", "Гагнаастай юу?", ["Тийм", "Үгүй"]]);
});

test("an earlier approval with another code is asked before the AI's question", () => {
  const memory = { code: "730439", description: "steel pipe", similar: false };
  const ask = askOf(newRow(result({ clarifying_question: "Гагнаастай юу?" }), { memory }));
  assert.equal(ask.kind, "code");
  assert.deepEqual(ask.options.map((c) => c.code), ["730630", "730439"]);
});

test("several 8-digit codes are offered, and picking one ends the questions", () => {
  const row = newRow(result({ nat_codes: [nat("73063010"), nat("73063090")] }));
  const ask = askOf(row);
  assert.equal(ask.kind, "nat");
  assert.equal(ask.options.length + ask.rest.length, 2);
  assert.equal(askOf(pickNat(row, "73063010")), null);
});

test("a low-confidence code with nothing to choose from is only confirmed; a code with no 8-digit code must be changed", () => {
  assert.equal(askOf(newRow(result({ confidence: 0.6 }))).kind, "confirm");
  assert.equal(askOf(newRow(result({ nat_codes: [] }))).kind, "pick");
});

test("the queue goes round, and leaves out rows waiting for the supplier", () => {
  const q = newRow(result({ clarifying_question: "?" }));
  const rows = [q, newRow(result()), { ...q, asked: true }, q, { ...q, state: "senior" }];
  assert.deepEqual(askQueue(rows), [0, 3]);
  assert.equal(nextAsk(rows, 0), 3);
  assert.equal(nextAsk(rows, 3), 0);
  assert.equal(nextAsk([newRow(result())], 0), null);
  assert.deepEqual(tally(rows), { ready: 1, mine: 2, supplier: 1, senior: 1 });
});

test("once the clerk leaves questions for the supplier, only those go in the message", () => {
  const q = newRow(result({ clarifying_question: "Гагнаастай юу?" }));
  assert.deepEqual(openQuestions([q, q]).map((a) => a.line), [1, 2]);
  assert.deepEqual(openQuestions([q, { ...q, asked: true }]).map((a) => a.line), [2]);
});

test("a choice between 8-digit codes can also go to the supplier", () => {
  const row = { ...newRow(result({ nat_codes: [nat("73063010", "Нимгэн"), nat("73063090", "Бусад")] })), asked: true };
  const [asked] = openQuestions([row]);
  assert.ok(asked.question.length > 5);
  assert.deepEqual(asked.answers, ["Нимгэн"]);
});

test("a pasted reply loses names, contacts and prices, and keeps the answers", () => {
  const reply = [
    "From: Li Wei <li@factory.cn>", "Subject: Re: shipment", "", "Dear Mr. Bold,", "", "1. The pipe is welded, price USD 4.20.",
    "Line 8: spare parts are for excavators", "Hello the pump is steel", "", "Best regards,", "", "Li Wei", "Shandong Steel Co., Ltd", "+86 138 1234 5678",
    "", "On Mon, Bat wrote:", "> 3. Is it lithium?", "> yes, lithium-ion",
  ].join("\n");
  const { text, hidden } = maskReply(reply);
  for (const secret of ["Li Wei", "factory.cn", "Bold", "4.20", "Shandong", "1234"]) assert.ok(!text.includes(secret), secret);
  for (const fact of ["1. The pipe is welded", "excavators", "Hello the pump is steel", "lithium-ion"]) assert.ok(text.includes(fact), fact);
  assert.ok(hidden >= 6);
});

test("the fork's root is the tariff level all choices share", () => {
  const path = (hs6, heading, sub) => ({ rank: 2, hs6, text: `Iron or steel articles > ${heading} > ${sub}`, nat_codes: [nat(`${hs6}00`)], similarity: 0.8 });
  // Two subheadings of one heading: the heading is the root.
  const pipes = newRow(result({ confidence: 0.5, search_top: "730690", candidates: [path("730630", "Other tubes", "Welded"), path("730690", "Other tubes", "Other")] }));
  const a = askOf(pipes);
  assert.equal(a.kind, "code");
  assert.deepEqual(forkRoot(pipes, a), { level: "Зүйл", code: "73.06", name: "Other tubes" });
  // Seamless and welded pipes sit in different headings of one chapter.
  const mixed = newRow(result({ confidence: 0.5, search_top: "730439", candidates: [path("730630", "Other tubes", "Welded"), path("730439", "Seamless tubes", "Other")] }));
  assert.deepEqual(forkRoot(mixed, askOf(mixed)), { level: "Бүлэг", code: "73", name: "Iron or steel articles" });
  // The AI's own question: the root is the code it stands on now.
  const asked = newRow(result({ clarifying_question: "Гагнаастай юу?", quick_replies: ["Тийм", "Үгүй"] }));
  const f = forkRoot(asked, askOf(asked));
  assert.deepEqual([f.level, f.code], ["AI-ийн санал", "7306.30.00"]);
});
