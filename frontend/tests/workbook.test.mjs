// The "Татварын тооцоо" sheet of the Excel download (src/lib/cost-sheet.ts). Run: npm test.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";
import ExcelJS from "exceljs";

registerHooks({
  resolve: (spec, ctx, next) => next(ctx.parentURL?.includes("/src/") && !ctx.parentURL.includes("/node_modules/") && /^\.\.?\//.test(spec) && !/\.\w+$/.test(spec) ? `${spec}.ts` : spec, ctx),
});
const { buildWorkbook } = await import("../src/lib/declaration.ts");
const { confirmRow, newRow, pickCode } = await import("../src/lib/rows.ts");

const nat = (code, measure) => ({
  code, mn: code, en: code, tax_types: [], pref_countries: [], measure, gaali_id: null, lab_required: false, gs_required: false, gs_license: false,
});
const row = (description, codes, measure, line, over = {}) => {
  const hs6 = codes[0].slice(0, 6);
  const nat_codes = codes.map((c) => nat(c, measure));
  const result = {
    description, code: hs6, code_text: "x", nat_codes, reason: "", gir_rule: null, confidence: 0.95, needs_review: false, decided_by: "agent",
    search_top: hs6, candidates: [{ rank: 1, hs6, text: "x", nat_codes, similarity: 0.9 }],
  };
  return { ...newRow(result, { line: { cell: description, qty: null, unit: null, origin: null, amount: null, ...line } }), ...over };
};
const ROWS = [
  row("Smartphone", ["85171300"], "U", { qty: "40", unit: "PCS", origin: "KR", amount: "12,400.00" }),
  row("Prado, 2 cars", ["87033312"], "U", { qty: "2", unit: "PCS", origin: "JP", amount: "260000" }),
  row("Petrol 92", ["27101214"], "KG", { qty: "20000", unit: "KG", origin: "RU", amount: "15000" }),
  row("Beer", ["22030000"], "L", { qty: "100", unit: "CTN", origin: "DE", amount: "900" }),
  row("Car without a picked code", ["87033312", "87033313"], "U", { qty: "1", unit: "PCS", amount: "20000" }),
  row("No price", ["61091000"], "U", {}),
];
const COSTS = { settings: { currency: "USD", fx: null, origin: null, certificate: false, freight: "2,500" }, fx: { date: "2026-12-20", rates: { USD: 3623.47 } } };
const SOURCE = { fileName: "invoice.csv", file: null, rows: [["Description"], ...ROWS.map((r) => [r.source])], currency: "USD" };

async function open(costs = COSTS, rows = ROWS) {
  const { blob } = await buildWorkbook(SOURCE, rows, costs);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await blob.arrayBuffer());
  return wb;
}

/** Recalculates a cell from its formula, without the stored results. */
function calc(ws, ref) {
  const v = ws.getCell(ref).value;
  const column = (col, a, b) => Array.from({ length: b - a + 1 }, (_, i) => calc(ws, `${col}${Number(a) + i}`));
  const add = (list) => list.reduce((s, n) => s + (Number(n) || 0), 0);
  if (v && typeof v === "object" && "formula" in v) {
    const blank = v.formula.match(/^IF\((\w+)="","",(.*)\)$/);
    if (blank && !calc(ws, blank[1])) return "";
    const js = (blank ? blank[2] : v.formula)
      .replaceAll("$", "")
      .replace(/SUMIF\(O(\d+):O(\d+),">0",([A-Z])\d+:\3\d+\)/g, (_, a, b, col) => {
        const landed = column("O", a, b);
        return String(add(column(col, a, b).filter((_, i) => landed[i] > 0)));
      })
      .replace(/SUM\(([A-Z])(\d+):\1(\d+)\)/g, (_, col, a, b) => String(add(column(col, a, b))))
      .replace(/\b([A-Z])(\d+)\b/g, (_, col, n) => `(${Number(calc(ws, col + n)) || 0})`)
      .replace(/(\d+)%/g, "($1/100)")
      .replaceAll("MAX(", "Math.max(");
    return new Function(`return ${js}`)();
  }
  return v;
}

test("sheets: the invoice, the declaration, the taxes and the reasons", async () => {
  assert.deepEqual((await open()).worksheets.map((w) => w.name), ["Нэхэмжлэх", "Мэдүүлэг", "Татварын тооцоо", "Үндэслэл"]);
});

test("every formula gives the amount the site shows", async () => {
  const ws = (await open()).getWorksheet("Татварын тооцоо");
  let checked = 0;
  ws.eachRow((r) =>
    r.eachCell((c) => {
      if (!c.formula) return;
      const [got, expected] = [calc(ws, c.address), c.result ?? ""];
      assert.ok(got === expected || Math.abs(got - expected) < 0.01, `${c.address} ${c.formula}: ${got} / ${expected}`);
      checked++;
    }),
  );
  assert.ok(checked >= 30, `${checked} formulas`);
});

test("the expensive cars include the extra excise above 360 million per car", async () => {
  const ws = (await open()).getWorksheet("Татварын тооцоо");
  const value = calc(ws, "F8");
  assert.ok(value / 2 > 360_000_000);
  assert.ok(Math.abs(calc(ws, "K8") - (2 * 4_000_000 + (value - 720_000_000) * 0.33)) < 0.01);
});

test("codes are text and what is missing is written next to the product", async () => {
  const ws = (await open()).getWorksheet("Татварын тооцоо");
  assert.equal(ws.getCell("C7").value, "85171300");
  assert.equal(ws.getCell("D7").value, "БНСУ");
  assert.match(ws.getCell("P10").value, /Тоо хэмжээг бичихэд/);
  assert.deepEqual(["K10", "M10", "N10", "O10"].map((ref) => calc(ws, ref)), ["", "", "", ""], "no total without the excise");
  assert.match(ws.getCell("P11").value, /8 оронтой код/);
  assert.match(ws.getCell("P12").value, /үнэ дутуу/);
  assert.match(ws.getCell("P8").value, /Япон: .*гэрчилгээтэй бол гаалийн татвар 0%/);
});

test("the reasons sheet says who settled each code", async () => {
  const sure = row("Smartphone", ["85171300"], "U", {});
  const unsure = { ...sure, state: "check", auto: false };
  const ws = (await open(null, [sure, confirmRow(unsure), pickCode(unsure, "851713"), unsure])).getWorksheet("Үндэслэл");
  assert.deepEqual(
    [2, 3, 4, 5].map((n) => ws.getCell(`D${n}`).value),
    ["AI", "AI, зуучлагч баталсан", "Зуучлагч гараар сонгосон", "Батлаагүй"],
  );
});

test("no prices: no tax sheet", async () => {
  const names = async (costs, rows) => (await open(costs, rows)).worksheets.map((w) => w.name);
  assert.ok(!(await names(COSTS, [ROWS[5]])).includes("Татварын тооцоо"));
  assert.ok(!(await names({ ...COSTS, settings: { ...COSTS.settings, currency: null } })).includes("Татварын тооцоо"));
  assert.ok(!(await names(null)).includes("Татварын тооцоо"));
});
