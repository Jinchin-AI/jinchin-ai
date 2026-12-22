// The recorded answers on the start page agree with the tariff and with themselves. Run: npm test.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { test } from "node:test";
registerHooks({
  resolve: (spec, ctx, next) => next(ctx.parentURL?.includes("/src/") && !ctx.parentURL.includes("/node_modules/") && /^\.\.?\//.test(spec) && !/\.\w+$/.test(spec) ? `${spec}.ts` : spec, ctx),
});
const { DEMO_ANSWERS } = await import("../src/lib/landing-demo.ts");

const tariff = JSON.parse(readFileSync(new URL("../src/lib/tariff.json", import.meta.url), "utf8"));
const codes = new Set(tariff.groups.flatMap(([, list]) => list.match(/\d{8}/g) ?? []));

test("every recorded answer ends in a real 8-digit code its own steps lead to", () => {
  for (const a of DEMO_ANSWERS) {
    assert.ok(codes.has(a.code), a.code);
    const hs6 = a.code.slice(0, 6);
    // Either the search had it, or a step says how it was found.
    assert.notEqual(a.shortlist.includes(hs6), a.steps.some((s) => s.adds), a.line);
    assert.ok(a.shortlist.includes(a.first), a.line);
    assert.ok(a.steps[0].text.includes(` ${a.kept} `), a.line);
    assert.equal(new Set(a.shortlist).size, a.shortlist.length);
  }
});

test("every code of the start page's made-up goods is in the tariff", async () => {
  const { BAG_ANSWERS, BAG_CODES, BAG_PARTS, INVOICE, WORDS_CODE } = await import("../src/lib/landing-goods.ts");
  for (const c of [...INVOICE.map((x) => x.code), ...Object.values(BAG_ANSWERS), WORDS_CODE]) assert.ok(codes.has(c), c);
  for (const c of BAG_CODES) assert.ok([...codes].some((n) => n.startsWith(c)), c);
  // The pieces are the invoice line itself, and every answer leads to one of the codes that were shown.
  assert.equal(BAG_PARTS.join(""), INVOICE[0].zh);
  for (const c of Object.values(BAG_ANSWERS)) assert.ok(BAG_CODES.includes(c.slice(0, 6)), c);
});

test("the start page's tax calculator gives the app's own sums", async () => {
  const { importTax, TAX_GOODS } = await import("../src/lib/landing-tax.ts");
  const { costOf } = await import("../src/lib/cost.ts");
  const { rateOf, TARIFF_DATE } = await import("../src/lib/tariff.ts");
  const on = new Date(TARIFF_DATE);
  for (const { code } of TAX_GOODS)
    for (const value of [1_000_000, 20_000_000, 123_456_789]) {
      const real = costOf({ code, value, qty: 1, origin: null, certificate: false, on });
      const ours = importTax(value, rateOf(code, "mfn", on).value, rateOf(code, "vat", on).value);
      // Nothing else is charged on these goods, so duty and VAT are the whole tax.
      assert.deepEqual(real.taxes.map((t) => t.kind), ["duty", "vat"], code);
      assert.ok(Math.abs(real.total - ours.total) < 0.01 && Math.abs(real.landed - ours.landed) < 0.01, code);
    }
});
