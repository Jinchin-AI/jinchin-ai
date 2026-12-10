// Client-side spreadsheet/CSV parser for whole-invoice & inventory uploads.
// Everything runs locally in the browser so only the chosen product description
// column is ever sent to the classification API (prices, company names, and PII stay out).

export type ParsedSheet = {
  fileName: string;
  rows: string[][];
  columns: { index: number; label: string; sample: string }[];
  defaultColumn: number;
  defaultSkipHeader: boolean;
  /** Supplier's own HS code column, if the invoice has one. */
  hsColumn: number | null;
  /** Product columns that may be sent with the description (material, composition...). */
  attributeColumns: number[];
  /** Attribute columns ticked by default. */
  detailColumns: number[];
  /** Quantity, unit and country-of-origin columns, kept in the browser for the declaration sheet. */
  qtyColumn: number | null;
  unitColumn: number | null;
  originColumn: number | null;
};

import { extractRows } from "./api";
import { maskText } from "./mask";
import { isPdfOrImage, readDocumentText, type ReadProgress } from "./pdf";

/** What the declaration needs from an invoice row besides the description. */
export type LineInfo = { cell: string; qty: string | null; unit: string | null; origin: string | null };

export type InvoiceItem = { line: string; hs: string | null; info: LineInfo };

const DESC_HEADER_RE =
  /(тайлбар|бараа|бүтээгдэхүүн|нэр|description|desc|product|item|goods|commodity|merchandise|article|name|title)/i;
const SKIP_HEADER_RE =
  /(үнэ|дүн|тоо|ширхэг|жин|огноо|дугаар|код|price|amount|total|qty|quantity|weight|date|invoice|no\.?|#|id|sku|hs|tariff|unit|currency|supplier|buyer|company)/i;

const HS_HEADER_RE = /(hs|h\.s\.|hs ?code|tariff|commodity code|customs code|тн ?вэд|бткус|гаалийн код|海关|编码)/i;
const DETAIL_HEADER_RE = /(material|composition|fabric|spec|specification|model|материал|найрлага|үзүүлэлт|загвар|состав)/i;
const QTY_HEADER_RE = /(qty|q'ty|quantity|тоо хэмжээ|^тоо$|тоо ширхэг|количество|数量)/i;
const UNIT_HEADER_RE = /^(unit|units|uom|u\/m|нэгж|хэмжих нэгж|ед\.? ?изм\.?|单位)$/i;
const ORIGIN_HEADER_RE = /(origin|country|гарал|улс|产地|原产)/i;
// Never offered as extra columns: money, quantities, parties, document numbers.
const PRIVATE_HEADER_RE =
  /(үнэ|дүн|тоо|ширхэг|жин|огноо|дугаар|price|amount|total|qty|quantity|weight|date|invoice|no\.?$|#|id|sku|unit|currency|supplier|buyer|seller|company|vendor|consignee|shipper|address|phone|email|нийлүүлэгч|худалдан|компани|хаяг|утас)/i;

function looksLikeHs(v: string): boolean {
  return /^\d{6,10}$/.test(v.replace(/[\s.]/g, ""));
}

function cellToString(v: unknown): string {
  if (v == null) return "";
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return String(v).replace(/\s+/g, " ").trim();
}

function detectDelimiter(text: string): string {
  const firstLine = text.split(/\r?\n/, 1)[0] ?? "";
  const counts = [",", ";", "\t"].map((d) => ({ d, n: firstLine.split(d).length - 1 }));
  counts.sort((a, b) => b.n - a.n);
  return counts[0].n > 0 ? counts[0].d : ",";
}

/** RFC-4180 compliant delimiter-separated parser (handles quotes, escaped quotes, newlines). */
function parseDelimited(raw: string, delimiter: string): string[][] {
  const text = raw.replace(/^\uFEFF/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(cell.replace(/\s+/g, " ").trim());
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell.replace(/\s+/g, " ").trim());
      if (row.some(Boolean)) rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += ch;
    }
  }
  row.push(cell.replace(/\s+/g, " ").trim());
  if (row.some(Boolean)) rows.push(row);
  return rows;
}

function looksLikeNumber(s: string): boolean {
  return /^[$€₮¥£]?\s*-?\d+([.,\s]\d+)*\s*(%|kg|g|pcs|ea|m|cm|mm|l|ml|usd|mnt|cny)?$/i.test(s);
}

function looksLikeHeaderRow(rows: string[][]): boolean {
  if (rows.length < 2) return false;
  const first = rows[0];
  const nonEmpty = first.filter(Boolean);
  if (nonEmpty.length === 0) return false;
  if (nonEmpty.some((c) => DESC_HEADER_RE.test(c) || SKIP_HEADER_RE.test(c))) return true;
  // If row 0 has short non-numeric labels and row 1 has numbers in some column, likely a header.
  const firstHasNumbers = nonEmpty.some(looksLikeNumber);
  const secondHasNumbers = rows[1].some((c) => c && looksLikeNumber(c));
  return !firstHasNumbers && secondHasNumbers && nonEmpty.every((c) => c.length <= 40);
}

function scoreColumn(rows: string[][], colIdx: number, hasHeader: boolean): number {
  const header = hasHeader ? (rows[0]?.[colIdx] ?? "") : "";
  let score = 0;
  if (header) {
    if (DESC_HEADER_RE.test(header)) score += 100;
    if (SKIP_HEADER_RE.test(header)) score -= 60;
  }

  const dataRows = (hasHeader ? rows.slice(1) : rows).slice(0, 50);
  const values = dataRows.map((r) => r[colIdx] ?? "").filter(Boolean);
  if (values.length === 0) return -1000;

  const textValues = values.filter((v) => !looksLikeNumber(v) && /[a-zA-Z\u0400-\u04FF]/.test(v));
  const textRatio = textValues.length / values.length;
  const avgLen = textValues.reduce((sum, v) => sum + v.length, 0) / Math.max(textValues.length, 1);

  score += textRatio * 40 + Math.min(avgLen, 60) * 0.8;
  return score;
}

export async function parseInvoiceFile(file: File, onProgress?: ReadProgress): Promise<ParsedSheet> {
  const name = file.name;
  const lower = name.toLowerCase();
  let rows: string[][];

  if (lower.endsWith(".xlsx")) {
    const { readSheet } = await import("read-excel-file/browser");
    const raw = await readSheet(file);
    rows = raw.map((r) => r.map(cellToString)).filter((r) => r.some(Boolean));
  } else if (lower.endsWith(".csv") || lower.endsWith(".tsv") || lower.endsWith(".txt")) {
    const text = await file.text();
    if (lower.endsWith(".txt")) {
      rows = text
        .replace(/^\uFEFF/, "")
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean)
        .map((l) => [l]);
    } else {
      const delimiter = lower.endsWith(".tsv") ? "\t" : detectDelimiter(text);
      rows = parseDelimited(text, delimiter);
    }
  } else if (isPdfOrImage(lower)) {
    // PDF / scan: read and mask in the browser, then only the masked text goes to /extract.
    const raw = await readDocumentText(file, onProgress);
    const { text } = maskText(raw);
    onProgress?.("Барааны мөрүүдийг ялгаж байна…");
    const items = await extractRows(text);
    rows = [
      ["Барааны тайлбар", "Материал, найрлага", "HS код"],
      ...items.map((r) => [r.description, r.material, r.hs_code]),
    ];
  } else {
    throw new Error("Зөвхөн .xlsx, .csv, .tsv, .txt, .pdf, .png, .jpg файл дэмжинэ.");
  }

  if (rows.length === 0) {
    throw new Error("Файл хоосон байна.");
  }

  const colCount = Math.max(...rows.map((r) => r.length));
  const padded = rows.map((r) => Array.from({ length: colCount }, (_, i) => r[i] ?? ""));
  const hasHeader = colCount > 1 && looksLikeHeaderRow(padded);

  const columns = Array.from({ length: colCount }, (_, index) => {
    const header = hasHeader ? padded[0][index] : "";
    const firstVal = (hasHeader ? padded.slice(1) : padded).find((r) => r[index])?.[index] ?? "";
    return {
      index,
      label: header || `Багана ${index + 1}`,
      sample: firstVal,
    };
  });

  let defaultColumn = 0;
  let bestScore = -Infinity;
  for (let i = 0; i < colCount; i++) {
    const s = scoreColumn(padded, i, hasHeader);
    if (s > bestScore) {
      bestScore = s;
      defaultColumn = i;
    }
  }

  const data = (hasHeader ? padded.slice(1) : padded).slice(0, 50);
  const valuesOf = (i: number) => data.map((r) => r[i]).filter(Boolean);
  const headerOf = (i: number) => (hasHeader ? padded[0][i] : "");

  let hsColumn: number | null = null;
  for (let i = 0; i < colCount; i++) {
    if (i === defaultColumn) continue;
    const vals = valuesOf(i);
    const ratio = vals.length ? vals.filter(looksLikeHs).length / vals.length : 0;
    if (ratio >= 0.6 && (HS_HEADER_RE.test(headerOf(i)) || ratio >= 0.9)) {
      hsColumn = i;
      break;
    }
  }

  const attributeColumns: number[] = [];
  const detailColumns: number[] = [];
  for (let i = 0; i < colCount; i++) {
    if (i === defaultColumn || i === hsColumn) continue;
    const header = headerOf(i);
    const vals = valuesOf(i);
    const texty = vals.length > 0 && vals.filter((v) => /[a-zA-ZЀ-ӿ]/.test(v) && !looksLikeNumber(v)).length / vals.length >= 0.6;
    if (!texty || PRIVATE_HEADER_RE.test(header)) continue;
    attributeColumns.push(i);
    if (DETAIL_HEADER_RE.test(header)) detailColumns.push(i);
  }

  const findColumn = (re: RegExp, ok: (vals: string[]) => boolean) => {
    if (!hasHeader) return null;
    for (let i = 0; i < colCount; i++) {
      if (i === defaultColumn || i === hsColumn) continue;
      const vals = valuesOf(i);
      if (re.test(headerOf(i).trim()) && vals.length > 0 && ok(vals)) return i;
    }
    return null;
  };
  const qtyColumn = findColumn(QTY_HEADER_RE, (vals) => vals.filter((v) => /\d/.test(v)).length / vals.length >= 0.6);
  const unitColumn = findColumn(UNIT_HEADER_RE, (vals) => vals.every((v) => v.length <= 12));
  const originColumn = findColumn(ORIGIN_HEADER_RE, (vals) => vals.every((v) => v.length <= 24));

  return {
    fileName: name,
    rows: padded,
    columns,
    defaultColumn,
    defaultSkipHeader: hasHeader,
    hsColumn,
    attributeColumns: attributeColumns.filter((c) => c !== originColumn && c !== unitColumn),
    detailColumns,
    qtyColumn,
    unitColumn,
    originColumn,
  };
}

/** "500 pcs" -> ["500", "pcs"] when the invoice keeps the unit inside the quantity cell. */
function splitQty(cell: string): [string, string | null] {
  const m = cell.match(/^([\d][\d\s.,]*)\s*([^\d\s][^\d]{0,10})$/);
  return m ? [m[1].trim(), m[2].trim()] : [cell, null];
}

/** One entry per invoice line: description plus ticked attributes, and the supplier's 6-digit code if given. */
export function extractItems(
  sheet: ParsedSheet,
  column: number,
  skipHeader: boolean,
  details: number[],
  hsColumn: number | null,
): InvoiceItem[] {
  return sheet.rows.slice(skipHeader ? 1 : 0).flatMap((r) => {
    const desc = (r[column] ?? "").trim();
    if (!desc) return [];
    const extra = details.map((i) => (r[i] ?? "").trim()).filter(Boolean);
    const digits = hsColumn == null ? "" : (r[hsColumn] ?? "").replace(/\D/g, "");
    const cell = (i: number | null) => (i == null ? null : (r[i] ?? "").trim() || null);
    let qty = cell(sheet.qtyColumn);
    let unit = cell(sheet.unitColumn);
    if (qty && !unit) [qty, unit] = splitQty(qty);
    return [
      {
        line: extra.length ? `${desc} (${extra.join(", ")})` : desc,
        hs: digits.length >= 6 ? digits.slice(0, 6) : null,
        info: { cell: desc, qty, unit, origin: cell(sheet.originColumn) },
      },
    ];
  });
}

export function extractColumnLines(sheet: ParsedSheet, columnIndex: number, skipHeader: boolean): string[] {
  const start = skipHeader ? 1 : 0;
  return sheet.rows
    .slice(start)
    .map((r) => (r[columnIndex] ?? "").trim())
    .filter(Boolean);
}
