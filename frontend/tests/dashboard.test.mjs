// Shipment dashboard figures: taxes by kind and by product, what is missing, requirements, origins. Run: npm test.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

registerHooks({
  resolve: (spec, ctx, next) =>
    next(ctx.parentURL?.includes("/src/") && !ctx.parentURL.includes("/node_modules/") && /^\.\.?\//.test(spec) && !/\.\w+$/.test(spec) ? `${spec}.ts` : spec, ctx),
});
const { rowCosts, sumCosts } = await import("../src/lib/cost.ts");
const { newRow } = await import("../src/lib/rows.ts");
const { missingOf, originsOf, requirementsOf, taxByKind, taxByProduct } = await import("../src/lib/dashboard.ts");

const DAY = new Date(2026, 11, 20);
const nat = (code, over = {}) => ({
  code, mn: code, en: code, tax_types: [], pref_countries: [], measure: "U", gaali_id: null, lab_required: false, gs_required: false, gs_license: false, ...over,
});
const classified = (codes, over) => {
  const hs6 = codes[0].slice(0, 6);
  const nat_codes = codes.map((c) => nat(c, over));
  return {
    description: "x", code: hs6, code_text: "x", nat_codes, reason: "", gir_rule: null, confidence: 0.95, needs_review: false, decided_by: "agent",
    search_top: hs6, candidates: [{ rank: 1, hs6, text: "x", nat_codes, similarity: 0.9 }],
  };
};
const line = (over) => ({ cell: "x", qty: null, unit: null, origin: null, amount: null, ...over });
const SETTINGS = { currency: "USD", fx: "3,600", origin: null, certificate: false, freight: "" };

const rows = [
  newRow(classified(["85171300"]), { source: "Phone", line: line({ qty: "40", origin: "KR", amount: "7,500.00" }) }),
  newRow(classified(["61091000"], { lab_required: true }), { source: "T-shirt", line: line({ qty: "500", origin: "China", amount: "2500" }) }),
  newRow(classified(["61091000"]), { source: "No price", line: line({ qty: "10" }) }),
];
const costs = rowCosts(rows, SETTINGS, {}, DAY);
const total = sumCosts(costs);

test("taxes by kind add up to the total and come largest first", () => {
  const kinds = taxByKind(total);
  assert.ok(kinds.length >= 2);
  assert.equal(Math.round(kinds.reduce((s, k) => s + k.amount, 0)), Math.round(total.total));
  assert.ok(kinds.every((k, i) => i === 0 || kinds[i - 1].amount >= k.amount));
  assert.ok(Math.abs(kinds.reduce((s, k) => s + k.share, 0) - 1) < 1e-9);
});

test("products by tax: only priced ones, largest first, with their parts", () => {
  const { top, rest } = taxByProduct(rows, costs);
  assert.deepEqual(top.map((p) => p.name), ["Phone", "T-shirt"]);
  assert.equal(rest.n, 0);
  const phone = top[0];
  assert.equal(Math.round(phone.parts.reduce((s, p) => s + p.amount, 0)), Math.round(phone.tax));
  assert.ok(phone.rate > 0 && phone.rate < 1);
  const one = taxByProduct(rows, costs, 1);
  assert.equal(one.top.length, 1);
  assert.equal(one.rest.n, 1);
  assert.equal(Math.round(one.rest.tax), Math.round(top[1].tax));
});

test("what is missing is counted by reason", () => {
  assert.deepEqual(missingOf(costs), { code: 0, rates: 0, value: 1 });
});

test("requirements list the products they apply to", () => {
  const lab = requirementsOf(rows).find((q) => q.flag === "lab");
  assert.deepEqual(lab.items.map((x) => x.name), ["T-shirt"]);
});

test("origins: value shares by country", () => {
  const o = originsOf(costs);
  assert.deepEqual(o.map((x) => x.origin), ["KR", "CN"]);
  assert.ok(Math.abs(o.reduce((s, x) => s + x.share, 0) - 1) < 1e-9);
  assert.equal(o[0].n, 1);
});
