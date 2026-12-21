// Packing list: weights read from the file, matched to the invoice, and the checks that use them. Run: npm test.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

registerHooks({
  resolve: (spec, ctx, next) =>
    next(
      spec === "read-excel-file/browser" ? "read-excel-file/node"
      : ctx.parentURL?.includes("/src/") && !ctx.parentURL.includes("/node_modules/") && /^\.\.?\//.test(spec) && !/\.\w+$/.test(spec) ? `${spec}.ts`
      : spec, ctx),
});
const { extractItems, parseInvoiceFile, weightScale } = await import("../src/lib/spreadsheet.ts");
const { matchLines, packLines, packRows, packTotals, qtyDiff, weightsOf, withPacks, withoutPacks } = await import("../src/lib/packing.ts");
const { weightsFromText } = await import("../src/lib/line-facts.ts");
const { rowCosts } = await import("../src/lib/cost.ts");
const { declQuantity, newRow } = await import("../src/lib/rows.ts");
const { oddCodes, readiness } = await import("../src/lib/readiness.ts");

const csv = (text) => new File([text], "packing.csv");
const lines = async (text) => {
  const s = await parseInvoiceFile(csv(text));
  return packLines(extractItems(s, s.defaultColumn, s.defaultSkipHeader, [], null));
};
const pl = (name, over = {}) => ({ name, qty: null, unit: null, net: null, gross: null, packages: null, ...over });

const nat = (code, over = {}) => ({
  code, mn: code, en: code, tax_types: [], pref_countries: [], measure: "U", gaali_id: null, lab_required: false, gs_required: false, gs_license: false, ...over,
});
const classified = (code8, over = {}) => {
  const hs6 = code8.slice(0, 6);
  const nat_codes = [nat(code8, over)];
  return {
    description: "x", code: hs6, code_text: "x", nat_codes, reason: "", gir_rule: null, confidence: 0.95, needs_review: false, decided_by: "agent",
    search_top: hs6, candidates: [{ rank: 1, hs6, text: "x", nat_codes, similarity: 0.9 }],
  };
};
const line = (cell, over = {}) => ({ cell, qty: "10", unit: "pcs", origin: null, amount: "100", ...over });
const row = (name, code8 = "85171300", lineOver = {}, natOver = {}) => newRow(classified(code8, natOver), { source: name, line: line(name, lineOver) });
const SETTINGS = { currency: "USD", fx: "3,600", origin: null, certificate: false, freight: "" };
const check = (rows, packing) => readiness(rows, rowCosts(rows, SETTINGS, {}, new Date(2026, 11, 20)), packing);
const kinds = (r) => Object.fromEntries(r.issues.map((i) => [i.kind, i.items.map((x) => x.name)]));

test("a packing list's columns: quantity, cartons, net and gross weight", async () => {
  const got = await lines(
    "Description,Qty (PCS),CTNS,N.W. (KGS),G.W. (KGS),CBM\n" +
      "Cotton T-shirt,1000,20,180.5,200,1.2\n" +
      "Denim jeans,500,25,300,325.5,1.5\n" +
      "TOTAL,1500,45,480.5,525.5,2.7\n",
  );
  assert.deepEqual(got, [
    pl("Cotton T-shirt", { qty: "1000", net: 180.5, gross: 200, packages: 20 }),
    pl("Denim jeans", { qty: "500", net: 300, gross: 325.5, packages: 25 }),
  ]);
});

test("weights per carton are multiplied by the cartons; grams and tonnes become kg", async () => {
  const got = await lines("Item,Cartons,N.W./CTN (KG),G.W./CTN (KG)\nBolts M8,10,12.5,13\n");
  assert.deepEqual([got[0].net, got[0].gross, got[0].packages], [125, 130, 10]);
  assert.deepEqual(weightScale("N.W. (G)"), { factor: 0.001, per: "line" });
  assert.deepEqual(weightScale("Gross weight (tons)"), { factor: 1000, per: "line" });
  assert.deepEqual(weightScale("Unit N.W. (kg)"), { factor: 1, per: "piece" });
});

test("carton numbers are not a count; a quantity in cartons gives way to the one in pieces", async () => {
  const got = await lines("CTN NO.,Description,Qty (CTNS),Qty (PCS),N.W.,G.W.\n1-10,Ceramic mugs,10,600,150,170\n11-15,Glass cups,5,300,60,72\n");
  assert.deepEqual(got.map((l) => [l.name, l.qty, l.packages]), [["Ceramic mugs", "600", 10], ["Glass cups", "300", 5]]);
});

test("an invoice with its own weights keeps them on the line; one without has none", async () => {
  const s = await parseInvoiceFile(new File(["Description,Qty,Unit price,Amount,N.W.(kg),G.W.(kg)\nLED bulbs,100,1.5,150,8,10\n"], "inv.csv"));
  const [item] = extractItems(s, s.defaultColumn, s.defaultSkipHeader, [], null);
  assert.equal(item.info.amount, "150");
  assert.deepEqual([item.info.net, item.info.gross], [8, 10]);
  const plain = await parseInvoiceFile(new File(["Description,Qty,Amount\nLED bulbs,100,150\n"], "inv.csv"));
  const [p] = extractItems(plain, plain.defaultColumn, plain.defaultSkipHeader, [], null);
  assert.equal(p.info.net, undefined);
});

test("matching: by name in any order, two lots of one product; by position only when no name matches", () => {
  const names = ["Cotton T-shirt", "Denim jeans", "Leather belt"];
  const list = [pl("Denim jeans"), pl("Cotton T-shirt lot 1"), pl("Cotton T-shirt lot 2"), pl("Wool scarf")];
  assert.deepEqual(matchLines(names, list).owner, [1, 0, 0, null]);
  // Another language, same number of lines: by position, marked as such.
  const zh = matchLines(["Cotton T-shirt", "Denim jeans"], [pl("棉T恤"), pl("牛仔裤")]);
  assert.deepEqual(zh, { owner: [0, 1], byOrder: [true, true] });
  // A leftover is never paired with another leftover.
  assert.deepEqual(matchLines(["Phone", "Charger"], [pl("Phone"), pl("USB cable")]).owner, [0, null]);
});

test("two lots are summed; a line on no invoice row is extra", () => {
  const { packs, extra } = packRows(
    ["Cotton T-shirt", "Denim jeans"],
    [
      pl("Cotton T-shirt", { qty: "600", unit: "pcs", net: 100, gross: 110, packages: 12 }),
      pl("Cotton T-shirt", { qty: "400", unit: "PCS", net: 80.5, gross: 90, packages: 8 }),
      pl("Rubber slippers", { qty: "50", net: 20, gross: 22, packages: 1 }),
    ],
  );
  assert.deepEqual(packs[0], { net: 180.5, gross: 200, packages: 20, qty: 1000, unit: "pcs", names: ["Cotton T-shirt"], byOrder: false });
  assert.equal(packs[1], null);
  assert.deepEqual(extra.map((l) => l.name), ["Rubber slippers"]);
});

test("quantities are compared only in the same unit", () => {
  const withPack = (lineOver, pack) => ({ ...row("Mugs", "69120000", lineOver), pack: { net: 1, gross: 2, packages: 1, names: ["Mugs"], byOrder: false, ...pack } });
  assert.deepEqual(qtyDiff(withPack({ qty: "1,000", unit: "pcs" }, { qty: 1200, unit: "PCS" })), { invoice: 1000, list: 1200, unit: "PCS" });
  assert.equal(qtyDiff(withPack({ qty: "1000", unit: "pcs" }, { qty: 1000, unit: "pieces" })), null);
  assert.equal(qtyDiff(withPack({ qty: "100", unit: "sets" }, { qty: 20, unit: "ctns" })), null);
});

test("goods declared in kg take their quantity from the net weight", () => {
  const cement = row("Portland cement", "25232900", { qty: "400", unit: "bags" }, { measure: "KG" });
  assert.equal(declQuantity(cement).needsInput, true);
  const weighed = { ...cement, pack: { net: 20000, gross: 20400, packages: 400, qty: 400, unit: "bags", names: ["Portland cement"], byOrder: false } };
  assert.deepEqual(declQuantity(weighed), { unit: "KG", qty: "20000", needsInput: false, byWeight: true });
  // Counted in pieces, declared in pieces: the weight does not matter.
  const phone = { ...row("Phone"), pack: weighed.pack };
  assert.equal(declQuantity(phone).qty, "10");
});

test("border check: weights are needed; the packing list finds what is missing or does not agree", () => {
  const rows = [row("Phone"), row("Charger", "85044000")];
  assert.deepEqual(kinds(check(rows)).weight, ["Phone", "Charger"]);
  assert.equal(check(rows).ready, 0);

  const { packs, extra } = packRows(["Phone", "Charger"], [pl("Phone", { qty: "12", unit: "pcs", net: 5, gross: 6, packages: 1 }), pl("USB cable", { net: 1, gross: 1.2 })]);
  const packing = { fileName: "pl.csv", lines: 2, extra };
  const r = check(withPacks(rows, packs), packing);
  const k = kinds(r);
  assert.deepEqual(k.packqty, ["Phone"]);
  assert.deepEqual(k.unlisted, ["Charger"]);
  assert.deepEqual(k.extra, ["USB cable"]);
  assert.equal(r.issues.find((i) => i.kind === "extra").items[0].index, null);
  assert.equal(k.weight, undefined);
  assert.equal(r.ready, 0);

  const fixed = check(withPacks([row("Phone", "85171300", { qty: "12" })], [{ ...packs[0] }]), { fileName: "pl.csv", lines: 1, extra: [] });
  assert.equal(fixed.ready, 1);
  assert.ok(fixed.issues.every((i) => !i.blocking));
});

test("net above gross stops the product; taking the list away brings back the invoice's own weights", () => {
  const r = row("Phone", "85171300", { net: 5, gross: 6 });
  assert.deepEqual(weightsOf(r), { net: 5, gross: 6, packages: null });
  const bad = { ...r, pack: { net: 9, gross: 6, packages: 1, qty: 10, unit: "pcs", names: ["Phone"], byOrder: false } };
  assert.ok(kinds(check([bad], { fileName: "pl", lines: 1, extra: [] })).netgross);
  assert.deepEqual(weightsOf(withoutPacks([bad])[0]), { net: 5, gross: 6, packages: null });
  assert.deepEqual(packTotals([bad, row("Charger")], [pl("Cable", { net: 1, gross: 2, packages: 1 })]), { net: 10, gross: 8, packages: 2, missing: 1 });
});

test("similar goods with different codes are flagged, different goods are not", () => {
  const rows = [
    row("Men's cotton knit T-shirt, short sleeve", "61091000"),
    row("Men's cotton knit T-shirt, long sleeve", "61099000"),
    row("Women's leather handbag", "42022100"),
    row("Women's leather shoes", "64039900"),
    row("LED light bulbs, E27, 9W", "85395200"),
    row("LED light bulbs, E14, 5W", "85395200"),
  ];
  assert.deepEqual([...oddCodes(rows)], [0, 1]);
  const issue = check(rows).issues.find((i) => i.kind === "consistency");
  assert.ok(issue && !issue.blocking);
});

test("a packing list read from a PDF: labelled weights, kg after numbers, or the header's column order", () => {
  const labelled = weightsFromText("Steel pipes 20 bundles N.W.: 1,200 kg G.W.: 1,260 kg", ["Steel pipes"]);
  assert.deepEqual(labelled, [{ net: 1200, gross: 1260, packages: 20 }]);
  const kg = weightsFromText("Rice cooker  100 PCS  50 CTNS  310 KGS  295 KGS", ["Rice cooker"]);
  assert.deepEqual(kg, [{ net: 295, gross: 310, packages: 50 }]);
  const table = weightsFromText(
    "DESCRIPTION  QTY  CTNS  N.W.(KGS)  G.W.(KGS)  CBM\nElectric kettle  600  50  540  600  3.5\nToaster  200  20  300  330  2",
    ["Electric kettle", "Toaster"],
  );
  assert.deepEqual(table, [{ net: 540, gross: 600, packages: 50 }, { net: 300, gross: 330, packages: 20 }]);
  assert.deepEqual(weightsFromText("Kettle 600 pcs", ["Kettle"]), [{ net: null, gross: null, packages: null }]);
});

test("the declaration sheet has packages and weights next to each product", async () => {
  const { buildWorkbook } = await import("../src/lib/declaration.ts");
  const { packs } = packRows(["Phone"], [pl("Phone", { qty: "10", unit: "pcs", net: 5, gross: 6.5, packages: 1 })]);
  const { blob } = await buildWorkbook({ fileName: "t", file: null, rows: [["a"]] }, withPacks([row("Phone")], packs));
  const { default: ExcelJS } = await import("exceljs");
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await blob.arrayBuffer());
  const ws = wb.getWorksheet("Мэдүүлэг");
  const head = ws.getRow(1).values;
  const at = (name) => head.indexOf(name);
  assert.deepEqual([ws.getRow(2).getCell(at("Баглаа, тоо")).value, ws.getRow(2).getCell(at("Бохир жин, кг")).value, ws.getRow(2).getCell(at("Цэвэр жин, кг")).value], [1, 6.5, 5]);
});
