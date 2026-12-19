// Landed-cost estimate: rates, origins, amounts and the sums (src/lib/cost.ts, tariff.ts, origin.ts, money.ts). Run: npm test.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";
import ExcelJS from "exceljs";

registerHooks({
  resolve: (spec, ctx, next) =>
    next(
      spec === "read-excel-file/browser" ? "read-excel-file/node"
      : ctx.parentURL?.includes("/src/") && !ctx.parentURL.includes("/node_modules/") && /^\.\.?\//.test(spec) && !/\.\w+$/.test(spec) ? `${spec}.ts`
      : spec, ctx),
});
const { costOf, rateLabels, rowCosts, sumCosts } = await import("../src/lib/cost.ts");
const { rateOf, sameRates } = await import("../src/lib/tariff.ts");
const { originCode, preferences } = await import("../src/lib/origin.ts");
const { currencyIn, parseAmount } = await import("../src/lib/money.ts");
const { extractItems, parseInvoiceFile } = await import("../src/lib/spreadsheet.ts");
const { newRow } = await import("../src/lib/rows.ts");
const { toSave } = await import("../src/lib/export-history.ts");

const DAY = new Date(2026, 11, 20);
const cost = (over) => costOf({ value: 100_000_000, qty: 1, origin: null, certificate: false, on: DAY, ...over });
const amounts = (c) => Object.fromEntries(c.taxes.map((t) => [t.kind, t.amount == null ? null : Math.round(t.amount)]));

// Checked by hand on gaali.mn on 2026-12-20.
for (const [code, name, expected] of [
  ["85171300", "smartphone", { mfn: 5, vat: 10, excise: null, fuel: null, eaeu: 0, jp: 0 }],
  ["85395200", "LED bulb", { mfn: 5, vat: 10, excise: null, fuel: null, eaeu: 0, jp: 0 }],
  ["27101214", "petrol, octane 92", { vat: 10, excise: null, fuel: 25.7 }],
  ["87033312", "diesel car, 2501-3500 cc, 4-6 years", { mfn: 5, vat: 10, excise: 4_000_000, fuel: null, jp: 0 }],
])
  test(`rates of ${code} (${name})`, () => {
    for (const [kind, value] of Object.entries(expected)) assert.equal(rateOf(code, kind, DAY)?.value ?? null, value, kind);
  });

test("a car: duty on the value, excise per car, VAT on all of it", () => {
  const c = cost({ code: "87033312" });
  assert.deepEqual(amounts(c), { duty: 5_000_000, excise: 4_000_000, vat: 10_900_000 });
  assert.equal(c.total, 19_900_000);
  assert.equal(c.landed, 119_900_000);
});

test("a certificate of origin lowers the duty, and the saving includes VAT", () => {
  const without = cost({ code: "87033312", origin: "JP" });
  assert.equal(without.total, 19_900_000);
  assert.equal(without.deal.saves, 5_500_000);
  const withIt = cost({ code: "87033312", origin: "JP", certificate: true });
  assert.equal(withIt.total, 14_400_000);
  assert.equal(without.total - withIt.total, without.deal.saves);
  assert.equal(cost({ code: "87033312", origin: "DE", certificate: true }).deal, null, "no trade deal with Germany");
});

test("cars above 360 million MNT pay 33% more on the part above, per car, since 2026-08-10", () => {
  assert.deepEqual(amounts(cost({ code: "87033312", value: 400_000_000 })), { duty: 20_000_000, excise: 4_000_000, luxury: 13_200_000, vat: 43_720_000 });
  assert.equal(amounts(cost({ code: "87033312", value: 600_000_000, qty: 2 })).luxury, undefined, "two cars of 300 million");
  assert.equal(amounts(cost({ code: "87033312", value: 400_000_000, on: new Date(2026, 7, 9) })).luxury, undefined, "before the law");
  assert.equal(amounts(cost({ code: "85171300", value: 400_000_000 })).luxury, undefined, "not a car");
});

test("petrol: fuel tax per kg, not excise", () => {
  const c = cost({ code: "27101214", value: 60_000_000, qty: 20_000 });
  assert.deepEqual(amounts(c), { duty: 0, fuel: 514_000, vat: 6_051_400 });
  assert.match(c.notes.join(), /0% ба 5%/, "gaali.mn lists two duties at once: the clerk is told");
});

test("a per-unit tax without the quantity gives no total instead of a wrong one", () => {
  const c = cost({ code: "22030000", qty: null });
  assert.equal(amounts(c).excise, null);
  assert.equal(c.total, null);
  assert.equal(c.landed, null);
});

test("an ended rate is still used, with a warning", () => {
  const c = cost({ code: "22082026", qty: 10 });
  assert.equal(amounts(c).excise, 287_000);
  assert.match(c.notes.join(), /2026-01-31/);
});

test("seasonal and future rates count only in their time", () => {
  assert.equal(rateOf("07133510", "mfn", new Date(2027, 0, 15)).value, 0);
  assert.equal(rateOf("07133510", "mfn", DAY), null, "only January to November");
  assert.equal(rateOf("22030000", "jp", DAY).value, 7.8125);
  assert.equal(rateOf("22030000", "jp", new Date(2027, 3, 2)).value, 6.25);
});

test("rate labels", () => {
  const text = (code, unit) => rateLabels(code, unit, DAY).map((r) => `${r.name} ${r.rate}`).join(" · ");
  assert.equal(text("85171300", "U"), "Гааль 5% · НӨАТ 10%");
  assert.equal(text("87033312", "U"), "Гааль 5% · Онцгой 4,000,000₮/ширхэг · НӨАТ 10%");
  assert.equal(text("27101214", "KG"), "Гааль 0% · Түлшний 25.7₮/кг · НӨАТ 10%");
});

test("unknown code: no estimate", () => assert.equal(cost({ code: "99999999" }), null));

test("sameRates", () => {
  assert.equal(sameRates(["87033312", "87033313"]), false);
  assert.equal(sameRates(["27102014", "99999999"]), false);
  assert.equal(sameRates([]), false);
});

for (const [raw, code] of [
  ["CN", "CN"], ["China", "CN"], ["P.R. China", "CN"], ["Хятад", "CN"], ["БНХАУ", "CN"], ["中国", "CN"], ["Made in Japan", "JP"], ["JAPAN", "JP"],
  ["Korea, Republic of", "KR"], ["БНСУ", "KR"], ["Russia", "RU"], ["ОХУ", "RU"], ["Россия", "RU"], ["USA", "US"], ["Taiwan, China", "TW"],
  ["", null], [null, null], ["Atlantis", null],
])
  test(`origin ${JSON.stringify(raw)}`, () => assert.equal(originCode(raw), code));

test("trade deals by country", () => {
  const names = (code, origin) => preferences(code, origin, DAY).map((p) => `${p.name} ${p.rate}`);
  assert.deepEqual(names("85171300", "RU"), ["ЕАЭЗХ 0"]);
  assert.deepEqual(names("85171300", "JP"), ["Япон 0"]);
  assert.deepEqual(names("85171300", "CN"), []);
  assert.deepEqual(names("85171300", null), ["Япон 0", "ЕАЭЗХ 0"]);
  assert.deepEqual(names("61091000", "RU"), [], "the EAEU deal does not cover every code");
});

for (const [raw, n] of [
  ["2,250.00", 2250], ["2250", 2250], ["1 250,50", 1250.5], ["1.250,50", 1250.5], ["$1,200", 1200], ["USD 12,400.00", 12400], ["1.250.000", 1250000],
  ["4.50", 4.5], ["4,5", 4.5], ["12,500", 12500], ["", null], [null, null], ["-", null], ["N/A", null], ["-50", null],
])
  test(`amount ${JSON.stringify(raw)}`, () => assert.equal(parseAmount(raw), n));

for (const [text, code] of [
  ["Total (USD)", "USD"], ["$1,200", "USD"], ["Amount RMB", "CNY"], ["金额(元)", "CNY"], ["Нийт үнэ (₮)", "MNT"], ["Үнэ, юань", "CNY"], ["Сумма, руб", "RUB"],
  ["Total EUR", "EUR"], ["Total HKD", "HKD"], ["¥120", "CNY"], ["JPY 1200", "JPY"], ["Total", null],
])
  test(`currency in ${JSON.stringify(text)}`, () => assert.equal(currencyIn(text), code));

async function upload(rows) {
  const wb = new ExcelJS.Workbook();
  wb.addWorksheet("Invoice").addRows(rows);
  const s = await parseInvoiceFile(new File([await wb.xlsx.writeBuffer()], "a.xlsx"));
  return { s, items: extractItems(s, s.defaultColumn, s.defaultSkipHeader, s.detailColumns, s.hsColumn) };
}

test("an invoice's line totals and currency are found", async () => {
  const { s, items } = await upload([
    ["Product Description", "Origin", "Qty", "Unit", "Unit Price (USD)", "Total (USD)"],
    ["Smartphone 5G", "KR", 40, "PCS", 310, 12400],
    ["Cement", "CN", 400, "BAG", 7.2, 2880],
  ]);
  assert.equal(s.currency, "USD");
  assert.deepEqual(items.map((x) => x.info.amount), ["12400", "2880"]);
  assert.ok(items.every((x) => !/12400|310|2880/.test(x.line)), "amounts are never part of the text sent to the AI");
});

test("without a total, the unit price times the quantity is used; weights are not money", async () => {
  const { s, items } = await upload([
    ["Барааны нэр", "Тоо", "Нэгж үнэ (юань)", "Нийт жин (кг)"],
    ["Цамц", 300, 6.5, 90],
    ["Даашинз", 200, 9.25, 80],
  ]);
  assert.equal(s.currency, "CNY");
  assert.deepEqual(items.map((x) => x.info.amount), ["1950", "1850"]);
});

const nat = (code, measure = "U") => ({
  code, mn: code, en: code, tax_types: [], pref_countries: [], measure, gaali_id: null, lab_required: false, gs_required: false, gs_license: false,
});
const classified = (codes, measure) => {
  const hs6 = codes[0].slice(0, 6);
  const nat_codes = codes.map((c) => nat(c, measure));
  return {
    description: "x", code: hs6, code_text: "x", nat_codes, reason: "", gir_rule: null, confidence: 0.95, needs_review: false, decided_by: "agent",
    search_top: hs6, candidates: [{ rank: 1, hs6, text: "x", nat_codes, similarity: 0.9 }],
  };
};
const line = (over) => ({ cell: "x", qty: null, unit: null, origin: null, amount: null, ...over });
const SETTINGS = { currency: "USD", fx: "3,600", origin: null, certificate: false, freight: "" };
const FX = { USD: 3623.47, CNY: 540.55 };

test("rows: amounts in the invoice currency, freight spread by value", () => {
  const rows = [
    newRow(classified(["85171300"]), { line: line({ qty: "40", unit: "PCS", origin: "KR", amount: "7,500.00" }) }),
    newRow(classified(["61091000"]), { line: line({ qty: "500", unit: "PCS", origin: "China", amount: "2500" }) }),
  ];
  const list = rowCosts(rows, { ...SETTINGS, freight: "1000" }, FX, DAY);
  assert.deepEqual(list.map((r) => Math.round(r.cost.value)), [7500 * 1.1 * 3600, 2500 * 1.1 * 3600]);
  const total = sumCosts(list);
  assert.equal(Math.round(total.value), 11_000 * 3600);
  assert.equal(total.counted, 2);
  assert.equal(Math.round(total.total), Math.round(39_600_000 * 0.155));
  assert.equal(Math.round(total.landed), Math.round(39_600_000 * 1.155));
});

test("rows: what is still missing is named, never guessed", () => {
  const states = (row, settings = SETTINGS) => rowCosts([row], settings, FX, DAY)[0].state;
  const phone = newRow(classified(["85171300"]), { line: line({ amount: "100" }) });
  assert.equal(states(phone), "done");
  assert.equal(states(phone, { ...SETTINGS, currency: null }), "value", "unknown currency");
  assert.equal(states(phone, { ...SETTINGS, fx: "" }), "value", "no exchange rate");
  assert.equal(Math.round(rowCosts([phone], { ...SETTINGS, fx: null }, FX, DAY)[0].cost.value), 362_347, "the customs rate of the day");
  assert.equal(states(newRow(classified(["85171300"]))), "value", "no amount");
  assert.equal(states(newRow(classified(["87033312", "87033313"]), { line: line({ amount: "100" }) })), "code", "the excise depends on the 8-digit code");
  assert.equal(states(newRow(classified(["99999999"]), { line: line({ amount: "100" }) })), "rates");
  assert.equal(states({ ...newRow(classified(["85171300"])), value: "250" }), "done", "typed by the clerk");
});

test("values and origins are never part of the saved history", () => {
  const row = { ...newRow(classified(["85171300"]), { line: line({ qty: "40", unit: "PCS", origin: "KR", amount: "987654.32" }) }), value: "876543.21", origin: "JP" };
  const saved = JSON.stringify(toSave([row], {}, []));
  assert.ok(saved.includes("85171300"));
  assert.ok(!/987654|876543|"KR"|"JP"/.test(saved));
});
