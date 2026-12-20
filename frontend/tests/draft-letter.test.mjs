import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

registerHooks({
  resolve: (spec, ctx, next) => next(ctx.parentURL?.includes("/src/") && !ctx.parentURL.includes("/node_modules/") && /^\.\.?\//.test(spec) && !/\.\w+$/.test(spec) ? `${spec}.ts` : spec, ctx),
});
const { usable } = await import("../src/lib/draft.ts");
const { letter, openQuestions } = await import("../src/lib/supplier-letter.ts");

const DAY = 86_400_000;
const row = (over = {}, result = {}) => ({ source: "Steel pipe", state: "check", edited: false, code: "730630", nat: null, result: { description: "Steel pipe", code: "730630", candidates: [], clarifying_question: "Гагнаастай юу?", quick_replies: ["Гагнаастай"], ...result }, ...over });

test("only lines that still need a fact go to the supplier, with their own line numbers", () => {
  const rows = [row({ state: "ready" }), row(), row({ edited: true }), row({}, { clarifying_question: " " }), row({ state: "senior", source: "Spare parts" })];
  assert.deepEqual(openQuestions(rows).map((q) => [q.line, q.product]), [[2, "Steel pipe"], [5, "Spare parts"]]);
});

test("the message pairs each product with its question", () => {
  const list = openQuestions([row(), row({ source: "Spare parts" })]);
  const text = letter(list, ["Welded or seamless?", "For which machine?"], "en");
  assert.match(text, /1\. Line 1: Steel pipe\n {3}Welded or seamless\?/);
  assert.match(text, /2\. Line 2: Spare parts\n {3}For which machine\?/);
  assert.match(letter(list, ["a", "b"], "zh"), /第2行: Spare parts/);
});

test("an old, empty or other-version draft is not offered", () => {
  const d = { v: 1, at: 10 * DAY, rows: [row()], total: 1 };
  assert.equal(usable(d, 11 * DAY), d);
  for (const bad of [null, "x", { ...d, v: 0 }, { ...d, rows: [] }, { ...d, at: 1 * DAY }]) assert.equal(usable(bad, 11 * DAY), null);
});
