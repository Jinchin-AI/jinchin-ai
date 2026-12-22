// Declaration-ready workbook: the broker's own invoice sheet untouched, plus "Мэдүүлэг", "Татварын тооцоо" and "Үндэслэл" sheets.
import { answersOf } from "./clarify";
import type { Workbook, Worksheet } from "exceljs";
import type { AgentStep } from "./api";
import { FLAG_LABEL, FLAGS, unitBy, unitLabel } from "./border";
import { rowOrigin } from "./cost";
import { addCostSheet, type CostSheetInput } from "./cost-sheet";
import { codePath, formatCode, gaaliUrl } from "./hs";
import { percent } from "./money";
import { countryName, preferences } from "./origin";
import { kgText, netAboveGross, qtyDiff, weightsOf } from "./packing";
import { checkReason, codeFlags, codeName, declQuantity, natsFor, READY_LABEL, STATE_LABEL, type Row } from "./rows";

export type Source = {
  fileName: string;
  file: File | null;
  rows: string[][];
  /** Excel sheet with the products. */
  sheetName?: string | null;
  /** Currency of the prices, when the invoice says it. */
  currency?: string | null;
};

/** A real number for Excel so quantities can be summed; anything unclear ("1.200,5", "2-3") stays as typed. */
function qtyCell(qty: string): number | string {
  const plain = /^\d{1,3}(,\d{3})+(\.\d+)?$/.test(qty) ? qty.replaceAll(",", "") : qty;
  return /^\d+(\.\d+)?$/.test(plain) ? Number(plain) : qty;
}

/** Who settled the code: for the "Үндэслэл" sheet and the printed report. */
export function decidedBy(row: Row): string {
  if (row.edited) return "Зуучлагч гараар сонгосон";
  if (row.clarified?.length) return `AI, нэмэлт хариултаар (${answersOf(row.clarified).map((a) => `«${a}»`).join(", ")})`;
  if (row.readyBy && READY_LABEL[row.readyBy]) return READY_LABEL[row.readyBy] as string;
  if (row.state === "ready") return `${row.result.decided_by === "agent" ? "AI" : "Хайлт"}${row.auto ? "" : ", зуучлагч баталсан"}`;
  return "Батлаагүй";
}

const norm = (v: string) => v.replace(/\s+/g, " ").trim().toLowerCase();

/** Row numbers of each goods line in the original sheet, matched by the description cell in order. */
function matchRows(ws: Worksheet, rows: Row[]): (number | null)[] {
  const texts: { n: number; cells: Set<string> }[] = [];
  ws.eachRow((r, n) => {
    const cells = new Set<string>();
    r.eachCell((c) => {
      const t = norm(c.text ?? "");
      if (t) cells.add(t);
    });
    texts.push({ n, cells });
  });
  const used = new Set<number>();
  let from = 0;
  return rows.map((row) => {
    const want = norm(row.line?.cell ?? row.source);
    const find = (start: number) => texts.findIndex((t, k) => k >= start && !used.has(k) && t.cells.has(want));
    let k = find(from);
    if (k < 0) k = find(0);
    if (k < 0) return null;
    used.add(k);
    from = k + 1;
    return texts[k].n;
  });
}

function sheetName(wb: Workbook, base: string): string {
  let name = base;
  for (let k = 2; wb.getWorksheet(name); k++) name = `${base} ${k}`;
  return name;
}

function styleHeader(ws: Worksheet, widths: number[]) {
  ws.columns.forEach((c, k) => {
    c.width = widths[k] ?? 14;
  });
  const head = ws.getRow(1);
  head.font = { bold: true };
  head.alignment = { vertical: "middle", wrapText: true };
  head.eachCell((c) => {
    c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE8F5EC" } };
    c.border = { bottom: { style: "thin", color: { argb: "FF15803D" } } };
  });
  ws.views = [{ state: "frozen", ySplit: 1 }];
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: widths.length } };
}

function steps(list: AgentStep[] | undefined): string {
  return (list ?? []).map((s, k) => `${k + 1}. ${typeof s === "string" ? s : s.summary}`).join("\n");
}

/** `costs`: currency, exchange rate and origin for the tax sheet. Without prices there is no such sheet. */
export async function buildWorkbook(
  source: Source,
  rows: Row[],
  costs?: CostSheetInput,
  /** Who checks a row that was handed on. */
  checker: string = STATE_LABEL.senior,
): Promise<{ blob: Blob; fileName: string; keptOriginal: boolean }> {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = "Жинчин AI";
  let keptOriginal = false;
  if (source.file && /\.xlsx$/i.test(source.file.name)) {
    try {
      await wb.xlsx.load(await source.file.arrayBuffer());
      keptOriginal = wb.worksheets.length > 0;
    } catch {
      keptOriginal = false;
    }
  }
  if (!keptOriginal) {
    wb.worksheets.slice().forEach((w) => wb.removeWorksheet(w.id));
    const inv = wb.addWorksheet("Нэхэмжлэх");
    source.rows.forEach((r) => inv.addRow(r));
  }
  const rowNo = matchRows((keptOriginal && source.sheetName && wb.getWorksheet(source.sheetName)) || wb.worksheets[0], rows);

  const decl = wb.addWorksheet(sheetName(wb, "Мэдүүлэг"));
  decl.addRow([
    "№", "Нэхэмжлэхийн мөр", "Барааны нэр", "БТКУС код", "БТКУС дахь нэр", "Хэмжих нэгж", "Тоо хэмжээ",
    "Нэхэмжлэх дэх тоо", "Баглаа, тоо", "Бохир жин, кг", "Цэвэр жин, кг", "Гарал үүсэл", ...FLAGS.map((f) => FLAG_LABEL[f]),
    "Хөнгөлөлттэй тариф", "Төлөв", "Тэмдэглэл",
  ]);
  rows.forEach((r, i) => {
    const flags = codeFlags(r.result, r.code, r.nat);
    const nats = natsFor(r.result, r.code);
    const q = declQuantity(r);
    const w = weightsOf(r);
    const diff = qtyDiff(r);
    const notes = [
      r.state === "check" ? checkReason(r) : "",
      r.nat ? "" : nats.length ? "8 оронтой кодоо сонгоно уу." : "8 оронтой код олдсонгүй.",
      r.natBy ? `«${r.natBy}» гэж бичсэн тул энэ 8 оронтой кодыг сонгосон.` : "",
      q.needsInput ? `Тоо хэмжээг ${unitBy(q.unit)} оруулна уу.` : "",
      q.byWeight ? "Тоо хэмжээг цэвэр жингээс авсан." : "",
      r.pack === null ? "Баглаа боодлын жагсаалтад алга." : "",
      diff ? `Баглаа боодлын жагсаалтад ${kgText(diff.list)}${diff.unit ? ` ${diff.unit}` : ""} гэж бичсэн, нэхэмжлэхтэй зөрж байна.` : "",
      netAboveGross(w) ? "Цэвэр жин бохир жингээс их байна." : "",
    ].filter(Boolean);
    const invoiceQty = [r.line?.qty, r.line?.unit].filter(Boolean).join(" ");
    const origin = rowOrigin(r, costs?.settings.origin);
    const deals = preferences(r.nat ?? nats[0]?.code ?? "", origin);
    decl.addRow([
      i + 1,
      rowNo[i] ?? "",
      r.source,
      r.nat ?? `${r.code} (дутуу)`,
      codeName(r),
      q.unit ? `${unitLabel(q.unit)} (${q.unit})` : "",
      qtyCell(q.qty),
      invoiceQty,
      w?.packages ?? "",
      w?.gross ?? "",
      w?.net ?? "",
      origin ? countryName(origin) : (r.line?.origin ?? ""),
      ...FLAGS.map((f) => (flags.includes(f) ? "Тийм" : "")),
      deals.map((d) => `${d.name} ${percent(d.rate)}`).join(", "),
      r.state === "senior" ? checker : STATE_LABEL[r.state],
      notes.join(" "),
    ]);
  });
  decl.getColumn(4).numFmt = "@";
  styleHeader(decl, [5, 10, 42, 14, 40, 14, 11, 16, 10, 12, 12, 12, 9, 9, 12, 13, 13, 20, 16, 48]);

  if (costs) addCostSheet(wb, sheetName(wb, "Татварын тооцоо"), rows, costs);

  const audit = wb.addWorksheet(sheetName(wb, "Үндэслэл"));
  audit.addRow([
    "№", "Барааны нэр", "Эцсийн код", "Хэрхэн сонгосон", "AI-ийн санал", "AI-ийн итгэл", "Ангиллын дүрэм", "Үндэслэл",
    "Бүлэг, зүйл, дэд зүйл", "AI-ийн алхмууд", "gaali.mn",
  ]);
  rows.forEach((r, i) => {
    const res = r.result;
    const cand = res.candidates.find((c) => c.hs6 === r.code);
    const path = codePath(r.code, cand?.text_mn || cand?.text || res.code_text)
      .map((s) => `${s.level} ${s.code}: ${s.text}`)
      .join(" › ");
    const link = natsFor(res, r.code).find((n) => n.code === r.nat)?.gaali_id ?? natsFor(res, r.code)[0]?.gaali_id;
    audit.addRow([
      i + 1,
      r.source,
      r.nat ?? r.code,
      decidedBy(r),
      formatCode(res.code),
      res.confidence != null ? `${Math.round(res.confidence * 100)}%` : "",
      res.gir_rule ?? "",
      r.edited ? `AI-ийн санал болгосон ${formatCode(res.code)} кодын оронд гараар сонгосон.` : res.reason,
      path,
      steps(res.steps),
      link ? gaaliUrl(link) : "",
    ]);
  });
  audit.getColumn(3).numFmt = "@";
  styleHeader(audit, [5, 40, 12, 22, 12, 12, 12, 60, 60, 50, 40]);
  [8, 9, 10].forEach((c) => (audit.getColumn(c).alignment = { wrapText: true, vertical: "top" }));

  const buf = await wb.xlsx.writeBuffer();
  const base = source.fileName.replace(/\.[^.]+$/, "") || "nekhemjlekh";
  return {
    blob: new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }),
    fileName: `${base} - мэдүүлэг.xlsx`,
    keptOriginal,
  };
}
