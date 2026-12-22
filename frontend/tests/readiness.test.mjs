// Border readiness: what stops a product, what papers to prepare. Run: npm test.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

registerHooks({
  resolve: (spec, ctx, next) =>
    next(ctx.parentURL?.includes("/src/") && !ctx.parentURL.includes("/node_modules/") && /^\.\.?\//.test(spec) && !/\.\w+$/.test(spec) ? `${spec}.ts` : spec, ctx),
});
const { rowCosts } = await import("../src/lib/cost.ts");
const { newRow } = await import("../src/lib/rows.ts");
const { readiness } = await import("../src/lib/readiness.ts");

const DAY = new Date(2026, 11, 20);
const nat = (code, over = {}) => ({
  code, mn: code, en: code, tax_types: [], pref_countries: [], measure: "U", gaali_id: null, lab_required: false, gs_required: false, gs_license: false, ...over,
});
const classified = (codes, over = {}, confidence = 0.95) => {
  const hs6 = codes[0].slice(0, 6);
  const nat_codes = codes.map((c) => nat(c, over));
  return {
    description: "x", code: hs6, code_text: "x", nat_codes, reason: "", gir_rule: null, confidence, needs_review: confidence < 0.9, decided_by: "agent",
    search_top: hs6, candidates: [{ rank: 1, hs6, text: "x", nat_codes, similarity: 0.9 }],
  };
};
const line = (over) => ({ cell: "x", qty: "10", unit: null, origin: null, amount: "100", net: 4, gross: 5, ...over });
const SETTINGS = { currency: "USD", fx: "3,600", origin: null, certificate: false, freight: "" };
const check = (rows) => readiness(rows, rowCosts(rows, SETTINGS, {}, DAY));

test("a clean, priced, weighed product with a confirmed code is ready", () => {
  const r = check([newRow(classified(["85171300"]), { source: "Phone", line: line({}) })]);
  assert.equal(r.ready, 1);
  assert.equal(r.total, 1);
  assert.ok(r.issues.every((i) => !i.blocking));
  const unweighed = check([newRow(classified(["85171300"]), { source: "Phone", line: line({ net: null, gross: null }) })]);
  assert.equal(unweighed.ready, 0);
  assert.deepEqual(unweighed.issues.filter((i) => i.blocking).map((i) => i.kind), ["weight"]);
});

test("blockers: unconfirmed code, missing price", () => {
  const rows = [
    newRow(classified(["85171300"], {}, 0.5), { source: "Unsure", line: line({}) }),
    newRow(classified(["85171300"]), { source: "No price", line: line({ amount: null }) }),
  ];
  const r = check(rows);
  assert.equal(r.ready, 0);
  const kinds = Object.fromEntries(r.issues.map((i) => [i.kind, i.items.map((x) => x.name)]));
  assert.deepEqual(kinds.code, ["Unsure"]);
  assert.deepEqual(kinds.value, ["No price"]);
  assert.ok(r.issues.filter((i) => i.blocking).length >= 2);
});

test("three counts: codes settled, papers complete, ready to declare", () => {
  const rows = [
    newRow(classified(["85171300"]), { source: "Ready", line: line({}) }),
    newRow(classified(["85171300"], {}, 0.5), { source: "Unsure", line: line({}) }),
    newRow(classified(["85171300"]), { source: "No price", line: line({ amount: null }) }),
    newRow(classified(["85171300"], {}, 0.5), { source: "Neither", line: line({ net: null, gross: null }) }),
  ];
  const r = check(rows);
  assert.deepEqual([r.codes, r.papers, r.ready, r.total], [2, 2, 1, 4]);
});

test("papers to prepare do not block: lab test, supplier's different code", () => {
  const rows = [newRow(classified(["61091000"], { lab_required: true }), { source: "T-shirt", line: line({}), supplierHs: "610990" })];
  const r = check(rows);
  const lab = r.issues.find((i) => i.kind === "lab");
  assert.ok(lab && !lab.blocking);
  assert.deepEqual(lab.items.map((x) => x.name), ["T-shirt"]);
  assert.ok(r.issues.some((i) => i.kind === "supplier"));
});

test("issues come blockers first, in a fixed order", () => {
  const rows = [
    newRow(classified(["61091000"], { lab_required: true }, 0.5), { source: "A", line: line({ amount: null }) }),
  ];
  const kinds = check(rows).issues.map((i) => i.kind);
  assert.deepEqual(kinds.slice(0, 2), ["code", "value"]);
  assert.ok(kinds.indexOf("lab") > kinds.indexOf("value"));
});
