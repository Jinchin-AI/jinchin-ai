// Quantities and amounts found again in PDF and OCR text (src/lib/line-facts.ts). Run: npm test.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

registerHooks({
  resolve: (spec, ctx, next) => next(ctx.parentURL?.includes("/src/") && !ctx.parentURL.includes("/node_modules/") && /^\.\.?\//.test(spec) && !/\.\w+$/.test(spec) ? `${spec}.ts` : spec, ctx),
});
const { factsFromText } = await import("../src/lib/line-facts.ts");
const { maskText } = await import("../src/lib/mask.ts");

const NAMES = [
  "Stainless steel kitchen sink, single bowl", "Women's cashmere sweater, knitted", "Toyota Land Cruiser Prado 2.8L diesel passenger car, 2022",
  "Portland cement, grey, 50 kg bags", "Canned lager beer 4.8% vol",
];
const PDF = `COMMERCIAL INVOICE
Buyer: Test Importer LLC, Ulaanbaatar, Mongolia
Currency: USD
No  Description of goods  Origin  Qty  Unit  Unit price  Amount
1  Stainless steel kitchen sink, single bowl  CN  120  PCS  38.00  4,560.00
2  Women's cashmere sweater, knitted  CN  100  PCS  45.00  4,500.00
3  Toyota Land Cruiser Prado 2.8L diesel passenger car, 2022  JP  1  PCS  38,000.00  38,000.00
4  Portland cement, grey, 50 kg bags  CN  20000  KG  0.15  3,000.00
5  Canned lager beer 4.8% vol  DE  2400  L  1.10  2,640.00
Total  52,700.00`;

test("a text PDF", () => {
  assert.deepEqual(factsFromText(PDF, NAMES), [
    { origin: "CN", qty: "120", unit: "PCS", amount: "4560" },
    { origin: "CN", qty: "100", unit: "PCS", amount: "4500" },
    { origin: "JP", qty: "1", unit: "PCS", amount: "38000" },
    { origin: "CN", qty: "20000", unit: "KG", amount: "3000" },
    { origin: "DE", qty: "2400", unit: "L", amount: "2640" },
  ]);
});

test("OCR text with table lines and misread letters: what is clear is kept, the rest stays empty", () => {
  const ocr = `Stainless steel kitchen sink, single bowl 38.00 4,560.00
Women's cashmere sweater, knitted oN | 100) Pcs | 45.00 4,500.00
Toyota Land Cruiser Prado 2.8L diesel passenger car, 2022 we | 1]rcs | 38,000.00 38,000.00`;
  assert.deepEqual(factsFromText(ocr, NAMES.slice(0, 3)), [
    { origin: "", qty: "", unit: "", amount: "" },
    { origin: "", qty: "100", unit: "Pcs", amount: "4500" },
    { origin: "", qty: "1", unit: "", amount: "38000" },
  ]);
});

test("price before quantity, numbers on the next line, quantities without prices", () => {
  assert.deepEqual(factsFromText("Coffee mugs 3.50 200 PCS 700.00", ["Coffee mugs"])[0], { origin: "", qty: "200", unit: "PCS", amount: "700" });
  assert.deepEqual(factsFromText("Stainless steel sink with single bowl\nSUS 304  CN  2  PCS  30.00  60.00", ["Stainless steel sink with single bowl"])[0], {
    origin: "CN", qty: "2", unit: "PCS", amount: "60",
  });
  assert.deepEqual(factsFromText("Packing list\nSteel pipes  300 KG", ["Steel pipes"])[0], { origin: "", qty: "300", unit: "KG", amount: "" });
});

test("same product twice: each line has its own numbers", () => {
  const twice = factsFromText("T-shirt  10  PCS  2.00  20.00\nT-shirt  50  PCS  2.00  100.00", ["T-shirt", "T-shirt"]);
  assert.deepEqual(twice.map((f) => f.amount), ["20", "100"]);
});

test("a name that is not in the text finds nothing", () => {
  assert.equal(factsFromText(PDF, ["Frozen salmon fillets"])[0].amount, "");
});

test("the text sent to the AI still has none of these amounts", () => {
  const sent = maskText(PDF).text;
  for (const amount of ["4,560.00", "38,000.00", "3,000.00", "52,700.00", "Test Importer"]) assert.ok(!sent.includes(amount), amount);
});
