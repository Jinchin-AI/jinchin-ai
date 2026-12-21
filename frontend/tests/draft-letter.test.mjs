import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

registerHooks({
  resolve: (spec, ctx, next) => next(ctx.parentURL?.includes("/src/") && !ctx.parentURL.includes("/node_modules/") && /^\.\.?\//.test(spec) && !/\.\w+$/.test(spec) ? `${spec}.ts` : spec, ctx),
});
const { keep, MAX_SHIPMENTS, newId, summary, usable } = await import("../src/lib/draft.ts");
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
  const d = { v: 1, at: 40 * DAY, rows: [row()], total: 1 };
  assert.equal(usable(d, 41 * DAY), d);
  for (const bad of [null, "x", { ...d, v: 0 }, { ...d, rows: [] }, { ...d, at: 10 * DAY }]) assert.equal(usable(bad, 41 * DAY), null);
});

test("the list entry of an invoice: name, products, what is left, the packing list", () => {
  const d = {
    id: "a", at: 5, total: 4, upload: { sheet: { fileName: "inv.xlsx" } }, packing: { fileName: "pl.xlsx", lines: 3, extra: [] },
    rows: [row({ state: "ready" }), row(), row({ state: "senior" })],
  };
  assert.deepEqual(summary(d), { id: "a", name: "inv.xlsx", at: 5, products: 4, ready: 1, open: 2, packing: "pl.xlsx" });
  assert.equal(summary({ ...d, upload: null, packing: undefined }).name, "Бичсэн бараа");
});

test("the list keeps the newest, recent ones only", () => {
  const entry = (id, at) => ({ id, name: id, at, products: 1, ready: 1, open: 0, packing: null });
  assert.deepEqual(keep([entry("old", 1 * DAY), entry("b", 39 * DAY), entry("a", 40 * DAY)], 41 * DAY).map((x) => x.id), ["a", "b"]);
  const many = Array.from({ length: MAX_SHIPMENTS + 5 }, (_, k) => entry(String(k), 40 * DAY + k));
  assert.equal(keep(many, 41 * DAY).length, MAX_SHIPMENTS);
  assert.equal(keep(many, 41 * DAY)[0].id, String(MAX_SHIPMENTS + 4));
  assert.notEqual(newId(), newId());
});
