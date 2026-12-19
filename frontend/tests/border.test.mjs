// Border tags of an 8-digit code (src/lib/border.ts). Run: npm test.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { test } from "node:test";

registerHooks({
  resolve: (spec, ctx, next) => next(ctx.parentURL?.includes("/src/") && !ctx.parentURL.includes("/node_modules/") && /^\.\.?\//.test(spec) && !/\.\w+$/.test(spec) ? `${spec}.ts` : spec, ctx),
});
const { flagDiff, flagsOf } = await import("../src/lib/border.ts");
const { borderRival, newRow } = await import("../src/lib/rows.ts");
const table = JSON.parse(readFileSync(new URL("../src/lib/tariff.json", import.meta.url), "utf8"));

// As the older backend sends it: every one of these says IMPORT_EXCISE_DUTY.
const nat = (code, over = {}) => ({
  code, mn: code, en: code, tax_types: ["IMPORT_VAT", "FAVORITE_DUTY", "IMPORT_EXCISE_DUTY"], pref_countries: [], measure: "U", gaali_id: null,
  lab_required: false, gs_required: false, gs_license: false, ...over,
});

// Checked by hand on gaali.mn on 2026-12-20.
for (const [code, name, flags] of [
  ["85171300", "smartphone", []],
  ["85395200", "LED bulb", []],
  ["27101214", "petrol, octane 92: a fuel tax, the excise is 0", ["fuel"]],
  ["87033312", "diesel car, 4-6 years", ["excise"]],
  ["22030000", "beer", ["excise"]],
  ["24022010", "cigarettes", ["excise"]],
])
  test(`${code} ${name}`, () => assert.deepEqual(flagsOf([nat(code)]), flags));

test("the other tags still come from the declaration form", () => {
  assert.deepEqual(flagsOf([nat("27101214", { lab_required: true, gs_license: true, gs_required: true })]), ["licence", "barcode", "lab", "fuel"]);
});

test("only cars, alcohol and tobacco have an excise, only petroleum a fuel tax", () => {
  const headings = { excise: new Set(), fuel: new Set() };
  for (const [rates, codes] of table.groups)
    for (const [kind] of rates) if (headings[kind]) for (const c of codes.match(/\d{8}/g)) headings[kind].add(c.slice(0, 4));
  assert.deepEqual([...headings.excise].sort(), ["2203", "2204", "2205", "2206", "2208", "2402", "2403", "2404", "8703"]);
  assert.deepEqual([...headings.fuel], ["2710"]);
});

test("a false excise no longer sends a product to the clerk", () => {
  const cand = (rank, code) => ({ rank, hs6: code.slice(0, 6), text: "x", similarity: 0.9, nat_codes: [nat(code, code === "85171400" ? { tax_types: [] } : {})] });
  const result = {
    description: "smartphone", code: "851713", code_text: "x", nat_codes: [nat("85171300")], reason: "", gir_rule: null, confidence: 0.95, needs_review: false,
    decided_by: "agent", search_top: "851714", candidates: [cand(1, "85171400"), cand(2, "85171300")],
  };
  assert.equal(borderRival(result, "851713"), null);
  assert.equal(newRow(result).state, "ready");
});

test("a real difference still does", () => {
  assert.deepEqual(flagDiff(flagsOf([nat("22030000")]), flagsOf([nat("22029100")])), ["excise"]);
});
