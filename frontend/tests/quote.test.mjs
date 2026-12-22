// Price quotes: line amounts, what the tax engine reads, totals with the fee, numbers and dates. Run: npm test.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

registerHooks({
  resolve: (spec, ctx, next) =>
    next(ctx.parentURL?.includes("/src/") && !ctx.parentURL.includes("/node_modules/") && /^\.\.?\//.test(spec) && !/\.\w+$/.test(spec) ? `${spec}.ts` : spec, ctx),
});
const { emptyLine, filled, lineAmount, lineInfo, quoteNumber, sheetTotals, feeOf, slim } = await import("../src/lib/quote.ts");

test("line amount is quantity times unit price, once both are numbers", () => {
  assert.equal(lineAmount({ qty: "40", price: "187.50" }), 7500);
  assert.equal(lineAmount({ qty: "1,000", price: "2.5" }), 2500);
  assert.equal(lineAmount({ qty: "", price: "2" }), null);
  assert.equal(lineAmount({ qty: "3", price: "abc" }), null);
});

test("only named lines are quoted, and the engine gets name, quantity, origin and amount", () => {
  const lines = [{ ...emptyLine(1), name: " Phone ", qty: "40", price: "187.5", origin: "KR" }, emptyLine(2)];
  assert.equal(filled(lines).length, 1);
  assert.deepEqual(lineInfo(lines[0]), { cell: "Phone", qty: "40", unit: null, origin: "KR", amount: "7500" });
  assert.equal(lineInfo({ ...lines[0], price: "" }).amount, null);
});

test("totals add the fee to goods and taxes; a line without taxes is not counted; a bad fee is none", () => {
  const line = (value, total) => ({ value, total });
  assert.deepEqual(sheetTotals({ lines: [line(1000, 150), line(500, null)], fee: 200 }), { value: 1000, taxes: 150, fee: 200, grand: 1350, missing: 1 });
  assert.deepEqual([feeOf("200,000"), feeOf(""), feeOf("-5"), feeOf("x")], [200000, 0, 0, 0]);
});

test("a kept answer has only the chosen code and the search's first, so a draft opens with the same warnings", () => {
  const c = (hs6) => ({ rank: 1, hs6, text: "", similarity: 1 });
  const r = slim({ code: "610990", candidates: [c("610910"), c("610990"), c("610510")], steps: ["x"], notes_used: [] });
  assert.deepEqual([r.candidates.map((x) => x.hs6), r.search_top, "steps" in r], [["610910", "610990"], "610910", false]);
});

test("quote number", () => {
  const d = new Date(2026, 11, 21);
  assert.match(quoteNumber(d), /^ҮС-20261221-[A-Z2-9]{4}$/);
  assert.equal(quoteNumber(d, () => 0), "ҮС-20261221-AAAA");
});
