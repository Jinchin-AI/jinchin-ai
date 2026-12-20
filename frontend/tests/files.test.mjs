// Uploaded files: wrong, empty, corrupt, badly encoded or oddly laid out (src/lib/spreadsheet.ts). Run: npm test.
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
const { extractItems, parseInvoiceFile, sheetNotes } = await import("../src/lib/spreadsheet.ts");
const { clip, FileError, hasBrokenLetters, numberList } = await import("../src/lib/file-check.ts");

const file = (name, ...parts) => new File(parts, name);
const csv = (text) => file("a.csv", text);
async function xlsx(sheets) {
  const wb = new ExcelJS.Workbook();
  for (const [name, rows] of Object.entries(sheets)) wb.addWorksheet(name).addRows(rows);
  return file("a.xlsx", await wb.xlsx.writeBuffer());
}
const read = async (f) => {
  const s = await parseInvoiceFile(f);
  const items = extractItems(s, s.defaultColumn, s.defaultSkipHeader, s.detailColumns, s.hsColumn);
  return { s, items, lines: items.map((x) => x.line), notes: sheetNotes(s, s.defaultColumn, s.defaultSkipHeader) };
};
const fails = (f, message) => assert.rejects(async () => parseInvoiceFile(await f), (e) => e instanceof FileError && message.test(e.message));

const OLE = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
const TABLE = [["Description", "Qty"], ["Shirt", 5], ["Shoe", 6]];

for (const [name, f, message] of [
  ["zero bytes", () => csv(""), /хоосон/],
  ["only blank lines", () => csv("\n\n , \n"), /хоосон/],
  ["Excel with no cells", () => xlsx({ A: [], B: [] }), /Excel файл хоосон/],
  ["only a header", () => xlsx({ A: [["Description", "Qty"]] }), /зөвхөн гарчиг/],
  ["unknown type", () => file("a.docx", "x"), /Энэ төрлийн файлыг унших боломжгүй/],
  ["no extension", () => file("invoice", "x"), /Энэ төрлийн файлыг унших боломжгүй/],
  ["old .xls", () => file("a.xls", OLE), /Хуучин \.xls/],
  ["password-protected Excel", () => file("a.xlsx", OLE), /нууц үгтэй/],
  ["PDF named .xlsx", () => file("a.xlsx", "%PDF-1.7"), /таарахгүй/],
  ["Excel named .csv", async () => file("a.csv", await (await xlsx({ A: TABLE })).arrayBuffer()), /таарахгүй/],
  ["Excel cut in half", async () => file("a.xlsx", (await (await xlsx({ A: TABLE })).arrayBuffer()).slice(0, 3000)), /гэмтсэн/],
  ["text named .xlsx", () => file("a.xlsx", "hello"), /гэмтсэн/],
  ["text named .pdf", () => file("a.pdf", "hello"), /гэмтсэн/],
  ["binary named .csv", () => file("a.csv", new Uint8Array([65, 0, 1, 2])), /текст файл биш/],
  ["over 20 MB", () => file("a.csv", new Uint8Array(20 * 1024 * 1024 + 1)), /хэт том/],
  ["no description column", () => csv("Code,Supplier name,Qty,Unit\n610910,ABC LLC,5,pcs\n620520,ABC LLC,6,pcs"), /багана олдсонгүй/],
  ["only numbers", () => csv("1,2\n3,4"), /багана олдсонгүй/],
  ["1001 products", () => csv("Description,Qty\n" + "Shirt,1\n".repeat(1001)), /1001 бараа/],
])
  test(`refused: ${name}`, () => fails(f(), message));

test("1000 products are accepted", async () => assert.equal((await read(csv("Description,Qty\n" + "Shirt,1\n".repeat(1000)))).items.length, 1000));

// Mongolian letters
const MN = "Барааны нэр,Тоо\nХөвөн цамц,5\nҮстэй бүтээгдэхүүн,6\n";
const MN_LINES = ["Хөвөн цамц", "Үстэй бүтээгдэхүүн"];
const cp1251 = (text) =>
  Uint8Array.from(text, (c) => {
    const old = { Ө: 0xaa, ө: 0xba, Ү: 0xaf, ү: 0xbf }[c];
    return old ?? (c >= "А" && c <= "я" ? c.charCodeAt(0) - 0x410 + 0xc0 : c.charCodeAt(0));
  });
const utf16 = (text) => new Uint8Array(Uint16Array.from("\uFEFF" + text, (c) => c.charCodeAt(0)).buffer);
for (const [name, bytes] of [["UTF-8", MN], ["UTF-8 with BOM", "\uFEFF" + MN], ["Windows-1251 with old Mongolian letters", cp1251(MN)], ["UTF-16 with tabs", utf16(MN.replaceAll(",", "\t"))]])
  test(`Mongolian CSV: ${name}`, async () => {
    const r = await read(file("a.csv", bytes));
    assert.deepEqual(r.lines, MN_LINES);
    assert.deepEqual(r.notes, []);
  });
test("unknown encoding is refused, not shown as wrong letters", () =>
  fails(file("a.csv", new Uint8Array([0xc3, 0xde, 0xb3, 0xc4, 0xb3, 0xb5, 0x2c, 0x35, 0x0a, 0xc4, 0x8f, 0x84])), /кодчилол/));
test("letters already lost in the file are pointed out", async () => {
  assert.match((await read(csv("Барааны нэр,Тоо\nб?тээгдэх??н,5\n"))).notes.join(), /эвдэрсэн/);
  for (const ok of ["Is it cotton? Yes", "Хөвөн үү? Тийм", "Шаардлагатай юу?", "Señor Ñandú"]) assert.equal(hasBrokenLetters(ok), false, ok);
  assert.equal(hasBrokenLetters("Ð‘Ð°Ñ€Ð°Ð°"), true);
});

// Finding the table and its columns
test("title, company and date lines above the table are not products", async () => {
  const f = await xlsx({ Invoice: [["COMMERCIAL INVOICE"], ["Company name", "ABC LLC", "Invoice no", "X-1"], [], ["No", "Description of goods", "Qty", "Unit", "Price"], [1, "Cotton shirt", 5, "pcs", 10], [2, "Leather shoe", 6, "pcs", 20]] });
  const r = await read(f);
  assert.deepEqual(r.lines, ["Cotton shirt", "Leather shoe"]);
  assert.deepEqual(r.items.map((x) => [x.info.qty, x.info.unit]), [["5", "pcs"], ["6", "pcs"]]);
  assert.equal(r.s.before.length, 2);
  assert.deepEqual(r.notes, []);
});
test("totals and the bank details under them are not products", async () => {
  const r = await read(csv("Description,Qty,Amount\nShirt,5,10\nTotal station for surveying,1,900\nTotal:,6,910\nBank: Khan bank 500,,\nSignature,,"));
  assert.deepEqual(r.lines, ["Shirt", "Total station for surveying"]);
});
test("a row with no description is left out, with its row number", async () => {
  const r = await read(await xlsx({ A: [["Description", "Qty"], ["Shirt", 5], [], [null, 7], ["Shoe", 6]] }));
  // One filled cell is not a product row; two are.
  assert.deepEqual(r.lines, ["Shirt", "Shoe"]);
  const two = await read(csv("Description,Qty,Unit\nShirt,5,pcs\n\n,7,pcs\nShoe,6,pcs"));
  assert.deepEqual(two.lines, ["Shirt", "Shoe"]);
  assert.match(two.notes.join(), /1 мөрөнд .*Мөрийн дугаар: 4\./);
});
test("the supplier's name is never picked as the description", async () => {
  assert.deepEqual((await read(csv("Supplier name,Product,Qty\nVery Long Trading Company Limited,Shirt,5\nVery Long Trading Company Limited,Shoe,6"))).lines, ["Shirt", "Shoe"]);
});
test('an "Item" column that only counts is not the description', async () => {
  const r = await read(csv("Item,Specification,Qty\n1,Cotton shirt,5\n2,Leather shoe,6"));
  assert.deepEqual(r.lines, ["Cotton shirt", "Leather shoe"]);
  assert.match(r.notes.join(), /«Specification»-ийг сонголоо/);
});
test("Chinese header and descriptions", async () => {
  assert.deepEqual((await read(csv("序号,货物名称,数量\n1,棉衬衫,5\n2,皮鞋,6"))).lines, ["棉衬衫", "皮鞋"]);
});
test("products are not mistaken for a header", async () => {
  assert.deepEqual((await read(csv("Notebook,5\nMidi dress,6"))).lines, ["Notebook", "Midi dress"]);
  assert.deepEqual((await read(file("a.txt", "Жинсэн өмд\nХөвөн цамц"))).lines, ["Жинсэн өмд", "Хөвөн цамц"]);
  assert.deepEqual((await read(file("a.txt", "Барааны нэр\nХөвөн цамц"))).lines, ["Хөвөн цамц"]);
  assert.deepEqual((await read(csv("Description of goods\nShirt\n"))).lines, ["Shirt"]);
});
test("a cover sheet before the invoice sheet is skipped", async () => {
  const r = await read(await xlsx({ Cover: [["ABC LLC"], ["Ulaanbaatar"]], Goods: TABLE }));
  assert.deepEqual([r.s.sheetName, r.lines], ["Goods", ["Shirt", "Shoe"]]);
});
test("CSV separators: semicolons with decimal commas, a title line, and sep=", async () => {
  const body = "Description;Qty;Price\nShirt;5;1,5\nShoe;6;2,5\n";
  for (const text of [body, "Invoice, 2026, ABC\n" + body, "sep=;\n" + body]) assert.deepEqual((await read(csv(text))).lines, ["Shirt", "Shoe"]);
});
test("inch marks do not swallow the following rows", async () => {
  assert.deepEqual((await read(csv('Description,Qty\nMonitor 24" LCD,5\n"Shirt, ""new""",6\nShoe,7'))).lines, ['Monitor 24" LCD', 'Shirt, "new"', "Shoe"]);
  assert.equal((await read(csv('Description,Qty\n"Monitor,5\nShoe,7'))).items.length, 2);
});

test("long descriptions are cut to what the server reads", () => {
  assert.equal(clip("a".repeat(1000)).length, 1000);
  assert.equal(clip("a".repeat(1500)).length, 1000);
  assert.equal(clip("a".repeat(999) + "😀").length, 999);
  assert.equal(numberList([1, 2, 3, 4, 5, 6, 7]), "1, 2, 3, 4, 5 ба өөр 2");
});
test("Excel output: row numbers come from the sheet that has the products", async () => {
  const { buildWorkbook } = await import("../src/lib/declaration.ts");
  const f = await xlsx({ Cover: [["ABC LLC"]], Goods: [["Title"], ...TABLE] });
  const { s, items } = await read(f);
  const result = { code: "610910", code_text: "", candidates: [], reason: "" };
  const rows = items.map((x) => ({ source: x.line, line: x.info, code: "610910", nat: "61091010", state: "ready", result }));
  const { blob } = await buildWorkbook({ fileName: "a", file: f, rows: s.rows, sheetName: s.sheetName }, rows);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await blob.arrayBuffer());
  assert.deepEqual([2, 3].map((n) => wb.getWorksheet("Мэдүүлэг").getRow(n).getCell(2).value), [3, 4]);
});
