// Price quotes: line amounts, what the tax engine reads, totals with the fee, numbers and dates. Run: npm test.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

registerHooks({
  resolve: (spec, ctx, next) =>
    next(ctx.parentURL?.includes("/src/") && !ctx.parentURL.includes("/node_modules/") && /^\.\.?\//.test(spec) && !/\.\w+$/.test(spec) ? `${spec}.ts` : spec, ctx),
});
const { emptyLine, filled, lineAmount, lineInfo, quoteNumber, quoteTotals, validUntil, ymd } = await import("../src/lib/quote.ts");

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

test("totals add the fee to the landed cost; a bad fee counts as none", () => {
  const sum = { counted: 2, missing: 0, value: 1000, taxes: {}, total: 150, landed: 1150, saved: 0, saves: 0 };
  assert.deepEqual(quoteTotals(sum, "200,000"), { value: 1000, taxes: 150, landed: 1150, fee: 200000, grand: 201150 });
  assert.equal(quoteTotals(sum, "").grand, 1150);
  assert.equal(quoteTotals(sum, "-5").fee, 0);
});

test("quote number and dates", () => {
  const d = new Date(2026, 11, 21);
  assert.match(quoteNumber(d), /^ҮС-20261221-[A-Z2-9]{4}$/);
  assert.equal(quoteNumber(d, () => 0), "ҮС-20261221-AAAA");
  assert.equal(ymd(validUntil(d, 14)), "2027.01.04");
});
