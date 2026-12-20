// "Татварын тооцоо" sheet of the Excel download. Amounts are formulas, so the broker can change a price or a rate there.
import type { Workbook, Worksheet } from "exceljs";
import { fxOf, lineValue, LUXURY_CAR, rowCosts, sumCosts, type CostSettings, type RowCost } from "./cost";
import type { Fx } from "./fx";
import { mnt, parseAmount, percent } from "./money";
import { countryName } from "./origin";
import { declQuantity, type Row } from "./rows";
import { TARIFF_DATE } from "./tariff";

export type CostSheetInput = { settings: CostSettings; fx: Fx };

const HEADER = [
  "№", "Барааны нэр", "БТКУС код", "Гарал үүсэл", "Үнэ", "Гаалийн үнэ, ₮", "Гааль, %", "Гаалийн татвар, ₮", "Нэгжид ногдох татвар, ₮",
  "Тоо хэмжээ", "Онцгой, түлшний татвар, ₮", "НӨАТ, %", "НӨАТ, ₮", "Нийт татвар, ₮", "Импортын нийт өртөг, ₮", "Тэмдэглэл",
];
const WIDTHS = [5, 40, 12, 13, 13, 17, 8, 17, 16, 11, 18, 8, 17, 17, 20, 60];
const HEAD_ROW = 6;
const FIRST = HEAD_ROW + 1;

const MISSING: Record<Exclude<RowCost["state"], "done">, string> = {
  code: "Тооцоонд ороогүй: 8 оронтой код сонгоогүй.",
  rates: "Тооцоонд ороогүй: gaali.mn дээр татварын хувь хэмжээ алга.",
  value: "Тооцоонд ороогүй: үнэ дутуу.",
};

/** Adds the sheet when at least one product has a value. */
export function addCostSheet(wb: Workbook, name: string, rows: Row[], { settings, fx }: CostSheetInput): Worksheet | null {
  const list = rowCosts(rows, settings, fx.rates);
  const rate = fxOf(settings, fx.rates);
  if (!rate || !list.some((c) => c.state === "done")) return null;

  const ws = wb.addWorksheet(name);
  ws.addRow(["Валют", "", settings.currency]);
  ws.addRow(["Ханш, ₮", "", rate, settings.fx == null ? `Гаалийн ханш, ${fx.date}` : "Гараар оруулсан ханш"]);
  ws.addRow(["Тээвэр, даатгал", "", parseAmount(settings.freight) ?? 0, "Барааны үнийн дүнд хувь тэнцүүлэн хуваарилсан"]);
  ws.addRow([`Ойролцоо тооцоо. Татварын хувь хэмжээ: gaali.mn, ${TARIFF_DATE}. Татварын чөлөөлөлт, гаалийн хураамж ороогүй. Мэдүүлэхийн өмнө шалгана уу.`]);
  ws.addRow([]);
  ws.addRow(HEADER);
  const last = FIRST + rows.length - 1;
  const prices = `$E$${FIRST}:$E$${last}`;

  rows.forEach((r, i) => {
    const c = list[i];
    const n = FIRST + i;
    const start = [i + 1, r.source, r.nat ?? (c.state === "done" ? c.code : r.code)];
    if (c.state !== "done") {
      ws.addRow([...start, "", lineValue(r) ?? "", ...Array(10).fill(""), MISSING[c.state]]);
      return;
    }
    const { cost, origin } = c;
    const of = (kind: string) => cost.taxes.find((t) => t.kind === kind);
    const perUnit = cost.taxes.filter((t) => t.perUnit);
    const qty = parseAmount(declQuantity(r).qty);
    const car = !!of("excise") && c.code.startsWith("8703");
    // Without the quantity the rest of the line stays blank: a total without the excise would be too low.
    const known = (formula: string, result: number | null) => ({
      formula: perUnit.length ? `IF(J${n}="","",${formula})` : formula,
      result: result ?? "",
    });
    const special = perUnit.length
      ? known(
          `I${n}*J${n}${car ? `+MAX(0,F${n}-J${n}*${LUXURY_CAR.over})*${LUXURY_CAR.percent}%` : ""}`,
          cost.total == null ? null : cost.taxes.filter((t) => t.perUnit || t.kind === "luxury").reduce((s, t) => s + (t.amount ?? 0), 0),
        )
      : 0;
    const notes = [
      cost.total == null ? "Тоо хэмжээг бичихэд татвар тооцогдоно." : "",
      cost.deal
        ? cost.deal.applied
          ? `${cost.deal.name}: гарал үүслийн гэрчилгээгээр гаалийн татвар ${percent(cost.deal.rate)} болсон.`
          : `${cost.deal.name}: гарал үүслийн гэрчилгээтэй бол гаалийн татвар ${percent(cost.deal.rate)} болж, ${mnt(cost.deal.saves)} хэмнэнэ.`
        : "",
      ...cost.notes,
    ].filter(Boolean);
    ws.addRow([
      ...start,
      origin ? countryName(origin) : "",
      lineValue(r),
      { formula: `E${n}*(1+$C$3/SUM(${prices}))*$C$2`, result: cost.value },
      of("duty")!.rate / 100,
      { formula: `F${n}*G${n}`, result: of("duty")!.amount ?? 0 },
      perUnit.reduce((s, t) => s + t.rate, 0) || "",
      perUnit.length && qty != null ? qty : "",
      special,
      of("vat")!.rate / 100,
      known(`(F${n}+H${n}+K${n})*L${n}`, of("vat")!.amount),
      known(`H${n}+K${n}+M${n}`, cost.total),
      known(`F${n}+N${n}`, cost.landed),
      notes.join(" "),
    ]);
  });

  // Like the site, the totals leave out lines whose taxes are not known yet.
  const sum = sumCosts(list);
  const sumOf = (col: string, result: number) => ({
    formula: `SUMIF($O$${FIRST}:$O$${last},">0",${col}${FIRST}:${col}${last})`,
    result,
  });
  const total = ws.addRow([
    "", "Нийт", "", "", { formula: `SUM(E${FIRST}:E${last})`, result: rows.reduce((s, r) => s + (lineValue(r) ?? 0), 0) },
    sumOf("F", sum.value), "", sumOf("H", sum.taxes.duty), "", "", sumOf("K", sum.taxes.excise + sum.taxes.luxury + sum.taxes.fuel), "",
    sumOf("M", sum.taxes.vat), sumOf("N", sum.total), sumOf("O", sum.landed), "",
  ]);

  style(ws, total.number);
  wb.calcProperties.fullCalcOnLoad = true; // a result of 0 is stored without a value
  return ws;
}

function style(ws: Worksheet, totalRow: number) {
  WIDTHS.forEach((w, i) => (ws.getColumn(i + 1).width = w));
  const head = ws.getRow(HEAD_ROW);
  head.font = { bold: true };
  head.alignment = { vertical: "middle", wrapText: true };
  for (let c = 1; c <= HEADER.length; c++) {
    head.getCell(c).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE8F5EC" } };
    head.getCell(c).border = { bottom: { style: "thin", color: { argb: "FF15803D" } } };
    ws.getRow(totalRow).getCell(c).border = { top: { style: "thin", color: { argb: "FF15803D" } } };
  }
  ws.getRow(totalRow).font = { bold: true };
  ws.getCell("A4").font = { italic: true, color: { argb: "FF57534E" } };
  ws.getCell("C2").numFmt = "#,##0.00";
  ws.getCell("C3").numFmt = "#,##0.00";
  ws.getCell("C1").alignment = { horizontal: "right" };
  for (let n = FIRST; n <= totalRow; n++) {
    for (const col of ["F", "H", "K", "M", "N", "O"]) ws.getCell(`${col}${n}`).numFmt = "#,##0";
    for (const col of ["G", "L"]) ws.getCell(`${col}${n}`).numFmt = "0.##%";
    ws.getCell(`E${n}`).numFmt = "#,##0.00";
    ws.getCell(`I${n}`).numFmt = "#,##0.##";
    ws.getCell(`C${n}`).numFmt = "@";
    ws.getCell(`B${n}`).alignment = { wrapText: true, vertical: "top" };
    ws.getCell(`P${n}`).alignment = { wrapText: true, vertical: "top" };
  }
  ws.views = [{ state: "frozen", ySplit: HEAD_ROW }];
}
