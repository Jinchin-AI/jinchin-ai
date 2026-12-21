// Client-side spreadsheet/CSV parser for whole-invoice & inventory uploads.
// Everything runs locally in the browser so only the chosen product description
// column is ever sent to the classification API (prices, company names, and PII stay out).

export type ParsedSheet = {
  fileName: string;
  /** The Excel sheet the products were read from. */
  sheetName: string | null;
  /** The product table, from its header row (or first product) on. */
  rows: string[][];
  /** Row number in the file for each of `rows`; null for a PDF or picture. */
  rowNumbers: number[] | null;
  /** Lines above the table: titles, company details. Never sent. */
  before: string[][];
  /** Letters such as ө, ү were already lost in the file. */
  broken: boolean;
  /** More pages than are read (PDF only): [read, total]. */
  pages: [number, number] | null;
  columns: { index: number; label: string; sample: string }[];
  defaultColumn: number;
  /** No header names the description column, so the clerk should check the choice. */
  unsureColumn: boolean;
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
  /** Line total, or the unit price when there is no total: for the cost estimate, kept in the browser. */
  amountColumn: number | null;
  priceColumn: number | null;
  /** ISO code of the prices, when the file says it. */
  currency: string | null;
  /** Net and gross weight and package count, as on a packing list. Kept in the browser. */
  netColumn?: number | null;
  grossColumn?: number | null;
  packagesColumn?: number | null;
  netScale?: WeightScale;
  grossScale?: WeightScale;
};

/** How a weight column counts: in kg, g or t, and for the line, per package or per piece. */
export type WeightScale = { factor: number; per: "line" | "package" | "piece" };

import { extractRows, MAX_LINES } from "./api";
import { checkFile, decodeText, FileError, hasBrokenLetters, numberList, orCorrupt, UNREADABLE } from "./file-check";
import { factsFromText, weightsFromText } from "./line-facts";
import { maskText } from "./mask";
import { supplierHs6 } from "./hs";
import { currencyIn, parseAmount } from "./money";
import { readDocumentText, type ReadProgress } from "./pdf";

/** What the declaration and the cost estimate need from an invoice row besides the description. Never sent. */
export type LineInfo = {
  cell: string;
  qty: string | null;
  unit: string | null;
  origin: string | null;
  /** Total of the line in the invoice currency. */
  amount?: string | null;
  /** Net and gross weight of the whole line in kg, and its packages. */
  net?: number | null;
  gross?: number | null;
  packages?: number | null;
};

export type InvoiceItem = { line: string; hs: string | null; info: LineInfo };

const DESC_HEADER_RE =
  /(тайлбар|бараа|бүтээгдэхүүн|нэр|description|desc|product|item|goods|commodity|merchandise|article|particulars|name|title|наименование|товар|品名|名称)/i;
const SKIP_HEADER_RE =
  /(үнэ|дүн|тоо|ширхэг|жин|огноо|дугаар|код|price|amount|total|qty|quantity|weight|date|invoice|no\.?|#|id|sku|hs|tariff|unit|currency|supplier|buyer|company)/i;

const HS_HEADER_RE = /(hs|h\.s\.|hs ?code|tariff|commodity code|customs code|тн ?вэд|бткус|гаалийн код|海关|编码)/i;
const DETAIL_HEADER_RE = /(material|composition|fabric|spec|specification|model|материал|найрлага|үзүүлэлт|загвар|состав)/i;
const QTY_HEADER_RE = /(qty|q'ty|quantity|тоо хэмжээ|^тоо$|тоо ширхэг|количество|数量)/i;
const UNIT_HEADER_RE = /^(unit|units|uom|u\/m|нэгж|хэмжих нэгж|ед\.? ?изм\.?|单位)$/i;
const ORIGIN_HEADER_RE = /(origin|country|гарал|улс|产地|原产)/i;
const NET_HEADER_RE = /\bn\.?\s?w\b|net\s*(weight|wt|wgt|mass)|цэвэр\s*жин|нетто|净重/i;
const GROSS_HEADER_RE = /\bg\.?\s?w\b|gross|бохир\s*жин|брутто|毛重/i;
const PACKAGES_HEADER_RE = /ctns?\b|cartons?|packages?|pkgs?\b|boxes|bags|хайрцаг|баглаа|мест|件数|箱数/i;
// "CTN NO. 1-10" numbers the cartons; it does not count them.
const NUMBERING_RE = /(ctns?|cartons?|box|pkgs?|packages?|хайрцаг)\s*(no\b|no\.|nos?\b|№|#|number|дугаар)|marks?\b/i;
const COUNT_HEADER = "qty|quantity|weight|kgs?\\b|pcs|тоо|ширхэг|жин|колич|вес|数量|重量|\\bn\\.?\\s?w\\b|\\bg\\.?\\s?w\\b|gross|нетто|брутто|ctns?\\b|cartons?|cbm";
const AMOUNT_HEADER_RE = new RegExp(`^(?!.*(${COUNT_HEADER})).*(amount|total|value|нийт|дүн|сумма|стоимость|金额|总价|总额|合计)`, "i");
const PRICE_HEADER_RE = new RegExp(`^(?!.*(${COUNT_HEADER})).*(price|үнэ|цена|单价)`, "i");
// Never offered as extra columns: money, quantities, parties, document numbers.
const PRIVATE_HEADER_RE =
  /(үнэ|дүн|тоо|ширхэг|жин|огноо|дугаар|price|amount|total|qty|quantity|weight|date|invoice|no\.?$|#|id|sku|unit|currency|supplier|buyer|seller|company|vendor|consignee|shipper|address|phone|email|нийлүүлэгч|худалдан|компани|хаяг|утас)/i;

// Whole words, so "Notebook" is not "no" and "Жинсэн өмд" (jeans) is not "жин" (weight).
// Chinese is written without spaces, so `chinese` words match anywhere.
const words = (list: string, chinese: string) => new RegExp(`(?<!\\p{L})(${list})(?!\\p{L})|${chinese}`, "iu");
const DESC_WORD =
  "тайлбар|бараа|барааны|бүтээгдэхүүн|бүтээгдэхүүний|нэр|description|descriptions|desc|products?|items?|goods|commodity|merchandise|articles?|particulars|name|title|наименование|товара?|описание";
const OTHER_WORD =
  "үнэ|дүн|нийт|тоо|ширхэг|хэмжээ|жин|огноо|дугаар|код|валют|price|amount|total|value|qty|quantity|weight|date|invoice|no|nr|id|sku|hs|code|tariff|units?|uom|currency|pcs|нэгж|origin|country|гарал|улс|цена|количество|сумма";
const DESC_CHINESE = "品名|名称|货物|商品";
const OTHER_CHINESE = "数量|单价|金额|编码";
const DESC_WORD_RE = words(DESC_WORD, DESC_CHINESE);
const OTHER_WORD_RE = words(OTHER_WORD, OTHER_CHINESE);
const HEADER_WORD_RE = words(`${DESC_WORD}|${OTHER_WORD}|material|composition|specification|model|brand|size|color|материал|найрлага|загвар|өнгө`, `${DESC_CHINESE}|${OTHER_CHINESE}`);
// Who buys and sells: never a product description, even when the header says "name".
const PARTY_HEADER_RE =
  /(supplier|buyer|seller|company|vendor|consignee|shipper|customer|address|phone|e-?mail|нийлүүлэгч|худалдан|борлуулагч|компани|захиалагч|хаяг|утас)/i;
const TOTAL_RE =
  /^((grand |sub[ -]?)?total( (amount|price|value|qty|quantity))?|нийт( (дүн|үнэ|тоо|жин))?|бүгд|бүгд дүн|дүн|итого|всего|合计|总计)\s*(\([^)]*\))?\s*:?$/i;
const HEADER_SEARCH_ROWS = 30;

function looksLikeHs(v: string): boolean {
  return /^\d{6,10}$/.test(v.replace(/[\s.]/g, ""));
}

/** Weights are written in kg unless the header says g or t, and for the line unless it says per carton or per piece. */
export function weightScale(header: string): WeightScale {
  const h = header.toLowerCase();
  const kg = /kg|кг|кило|公斤/.test(h);
  const factor = /\b(tons?|tonnes?|mt)\b|тонн|\(t\)|吨/.test(h) ? 1000 : !kg && /\(g\)|\bgrams?\b|грамм|\(гр\)|克/.test(h) ? 0.001 : 1;
  const per = /(\/|per\s*|each\s*)(ctn|carton|box|pkg|package|bag|хайрцаг)/.test(h)
    ? "package"
    : /(\/|per\s*)(pc|pcs|piece|unit|ширхэг)\b|\bunit\s*(n\.?\s?w|g\.?\s?w|weight)/.test(h)
      ? "piece"
      : "line";
  return { factor, per };
}

function cellToString(v: unknown): string {
  if (v == null) return "";
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return String(v).replace(/\s+/g, " ").trim();
}

/** The separator that splits most lines into the same number of cells; titles above the table do not matter. */
function detectDelimiter(text: string): string {
  const lines = text.split(/\r?\n/, 40).map((l) => l.replace(/"[^"]*"/g, "")).filter((l) => l.trim());
  let best = { d: ",", lines: 0, n: 0 };
  for (const d of [",", ";", "\t"]) {
    const counts = new Map<number, number>();
    for (const l of lines) {
      const n = l.split(d).length - 1;
      if (n > 0) counts.set(n, (counts.get(n) ?? 0) + 1);
    }
    for (const [n, found] of counts) if (found > best.lines || (found === best.lines && n > best.n)) best = { d, lines: found, n };
  }
  return best.d;
}

/** RFC-4180 compliant delimiter-separated parser (handles quotes, escaped quotes, newlines). Empty rows stay, to keep row numbers. */
export function parseDelimited(text: string, delimiter: string, quotes = true): string[][] {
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
    } else if (quotes && ch === '"' && !cell.trim()) {
      // Only at the start of a cell: in  Monitor 24" LCD  it is an inch mark.
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(cell.replace(/\s+/g, " ").trim());
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell.replace(/\s+/g, " ").trim());
      rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += ch;
    }
  }
  // A quote that never closes would swallow the rest of the file.
  if (inQuotes) return parseDelimited(text, delimiter, false);
  row.push(cell.replace(/\s+/g, " ").trim());
  rows.push(row);
  return rows;
}

function looksLikeNumber(s: string): boolean {
  return /^[$€₮¥£]?\s*-?\d+([.,\s]\d+)*\s*(%|kg|g|pcs|ea|m|cm|mm|l|ml|usd|mnt|cny)?$/i.test(s);
}

function looksLikeHeaderRow(rows: string[][]): boolean {
  if (rows.length < 2) return false;
  const nonEmpty = rows[0].filter(Boolean);
  if (nonEmpty.length === 0 || nonEmpty.some((c) => looksLikeNumber(c) || c.length > 60)) return false;
  if (nonEmpty.some((c) => HEADER_WORD_RE.test(c) || PARTY_HEADER_RE.test(c))) return true;
  // If row 0 has short non-numeric labels and row 1 has numbers in some column, likely a header.
  return rows[1].some((c) => c && looksLikeNumber(c)) && nonEmpty.every((c) => c.length <= 40);
}

/**
 * Where the product table starts. Invoices often have a title, company names and dates above it:
 * the header is the row near the top with the most header words, one of them for the description.
 */
function findTable(rows: string[][]): { start: number; hasHeader: boolean } {
  let best = { start: -1, hits: 1 };
  rows.slice(0, HEADER_SEARCH_ROWS).forEach((row, start) => {
    const cells = row.filter(Boolean);
    if (cells.some((c) => looksLikeNumber(c) || c.length > 60)) return;
    const hits = cells.filter((c) => HEADER_WORD_RE.test(c)).length;
    if (hits > best.hits && cells.some((c) => DESC_WORD_RE.test(c) && !PARTY_HEADER_RE.test(c))) best = { start, hits };
  });
  if (best.start >= 0 && best.start < rows.length - 1) return { start: best.start, hasHeader: true };
  // No clear header: still leave out title lines (one filled cell above rows with several).
  const filled = (r: string[]) => r.filter(Boolean).length;
  const wide = rows.filter((r) => filled(r) > 1).length > rows.length / 2;
  const start = wide ? rows.findIndex((r) => filled(r) > 1) : 0;
  if (rows[0].length === 1) {
    // One column: a header only if it is nothing but header words ("Барааны нэр", "Description of goods"), never a product.
    const label = rows[0][0].split(/\s+/).filter((w) => !/^(of|the|and|&|\/)$/i.test(w));
    return { start: 0, hasHeader: rows.length > 1 && DESC_WORD_RE.test(rows[0][0]) && label.every((w) => HEADER_WORD_RE.test(w)) };
  }
  return { start, hasHeader: looksLikeHeaderRow(rows.slice(start)) };
}

const NOT_DESCRIPTION = -1000;

function scoreColumn(rows: string[][], colIdx: number, hasHeader: boolean): number {
  const header = hasHeader ? (rows[0]?.[colIdx] ?? "") : "";
  let score = 0;
  if (header) {
    if (PARTY_HEADER_RE.test(header) || (OTHER_WORD_RE.test(header) && !DESC_WORD_RE.test(header))) return NOT_DESCRIPTION;
    if (DESC_HEADER_RE.test(header)) score += 100;
    if (SKIP_HEADER_RE.test(header)) score -= 60;
  }

  const dataRows = (hasHeader ? rows.slice(1) : rows).slice(0, 50);
  const values = dataRows.map((r) => r[colIdx] ?? "").filter(Boolean);
  if (values.length === 0) return NOT_DESCRIPTION;

  const textValues = values.filter((v) => !looksLikeNumber(v) && /\p{L}/u.test(v) && !looksLikeHs(v));
  const textRatio = textValues.length / values.length;
  if (textRatio < 0.3) return NOT_DESCRIPTION; // e.g. an "Item" column that only counts 1, 2, 3
  const avgLen = textValues.reduce((sum, v) => sum + v.length, 0) / Math.max(textValues.length, 1);

  score += textRatio * 40 + Math.min(avgLen, 60) * 0.8;
  return score;
}

type RawTable = { rows: string[][]; sheetName?: string; numbered?: boolean; pages?: [number, number] | null };

async function readTable(file: File, onProgress?: ReadProgress): Promise<RawTable> {
  const kind = await checkFile(file);
  if (kind === "excel") {
    const { default: readSheets } = await import("read-excel-file/browser");
    const sheets = (await orCorrupt(() => readSheets(file))).map((s) => ({ name: s.sheet, rows: s.data.map((r) => r.map(cellToString)) }));
    const filled = sheets.filter((s) => s.rows.some((r) => r.some(Boolean)));
    if (filled.length === 0) throw new FileError("Excel файл хоосон байна. Бараа бичсэн файлаа оруулна уу.");
    // The first sheet may be a cover page: prefer one whose header names the description column.
    const withHeader = filled.find((s) => {
      const rows = s.rows.filter((r) => r.some(Boolean));
      const t = findTable(rows);
      return t.hasHeader && rows[t.start].some((c) => DESC_WORD_RE.test(c) && !PARTY_HEADER_RE.test(c));
    });
    const sheet = withHeader ?? filled[0];
    return { rows: sheet.rows, sheetName: sheet.name };
  }
  if (kind === "text") {
    const text = decodeText(new Uint8Array(await file.arrayBuffer()));
    const lower = file.name.toLowerCase();
    if (lower.endsWith(".txt")) return { rows: text.split(/\r?\n/).map((l) => [l.trim()]) };
    // Excel may write its separator on the first line: "sep=;".
    const sep = text.match(/^sep=(.)\r?\n/i);
    const rows = parseDelimited(sep ? text.slice(sep[0].length) : text, sep?.[1] ?? (lower.endsWith(".tsv") ? "\t" : detectDelimiter(text)));
    return { rows: sep ? [[], ...rows] : rows };
  }
  // PDF / scan: read and mask in the browser, then only the masked text goes to /extract.
  const { text: raw, pages } = await orCorrupt(() => readDocumentText(file, onProgress), UNREADABLE);
  const { text } = maskText(raw);
  onProgress?.("Барааны мөрүүдийг ялгаж байна…");
  const items = await extractRows(text);
  if (items.length === 0) throw new FileError("Файлаас барааны мөр олдсонгүй. Илүү тод скан эсвэл Excel файл оруулна уу.");
  const names = items.map((r) => r.description);
  const facts = factsFromText(raw, names);
  const weights = weightsFromText(raw, names);
  // Packing lists only: an invoice without weights keeps its columns.
  const weighed = weights.some((w) => w.net != null || w.gross != null);
  const kg = (n: number | null) => (n == null ? "" : String(n));
  const currency = currencyIn(raw);
  return {
    rows: [
      [
        "Барааны нэр", "Материал, найрлага", "БТКУС код", "Гарал үүсэл", "Тоо хэмжээ", "Нэгж", `Нийт үнэ${currency ? ` (${currency})` : ""}`,
        ...(weighed ? ["Цэвэр жин (кг)", "Бохир жин (кг)", "Хайрцаг"] : []),
      ],
      ...items.map((r, i) => [
        r.description, r.material, r.hs_code, facts[i].origin, facts[i].qty, facts[i].unit, facts[i].amount,
        ...(weighed ? [kg(weights[i].net), kg(weights[i].gross), kg(weights[i].packages)] : []),
      ]),
    ],
    numbered: false,
    pages,
  };
}

/** Read an invoice and find its product table. Throws a FileError the clerk can act on. */
export async function parseInvoiceFile(file: File, onProgress?: ReadProgress): Promise<ParsedSheet> {
  const name = file.name;
  const table = await readTable(file, onProgress);
  const filled = table.rows.map((cells, i) => ({ cells, n: i + 1 })).filter((r) => r.cells.some(Boolean));
  if (filled.length === 0) throw new FileError("Файл хоосон байна.");

  const colCount = filled.reduce((n, r) => Math.max(n, r.cells.length), 0);
  const all = filled.map((r) => Array.from({ length: colCount }, (_, i) => r.cells[i] ?? ""));
  const { start, hasHeader } = findTable(all);
  const padded = all.slice(start);
  if (colCount > 1 && padded.length === 1 && padded[0].filter(Boolean).every((c) => HEADER_WORD_RE.test(c)))
    throw new FileError("Файлд зөвхөн гарчиг байна, барааны мөр алга.");

  const columns = Array.from({ length: colCount }, (_, index) => {
    const header = hasHeader ? padded[0][index] : "";
    const firstVal = (hasHeader ? padded.slice(1) : padded).find((r) => r[index])?.[index] ?? "";
    return {
      index,
      label: header || `${index + 1}-р багана`,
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

  if (bestScore <= NOT_DESCRIPTION)
    throw new FileError("Барааны нэр бичсэн багана олдсонгүй. Бараагаа бичсэн баганын гарчгийг «Барааны нэр» эсвэл «Description» болгоод дахин оруулна уу.");
  const candidates = columns.filter((c) => scoreColumn(padded, c.index, hasHeader) > NOT_DESCRIPTION).length;
  const unsureColumn = hasHeader ? !DESC_WORD_RE.test(padded[0][defaultColumn]) : candidates > 1;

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
    const texty = vals.length > 0 && vals.filter((v) => /\p{L}/u.test(v) && !looksLikeNumber(v)).length / vals.length >= 0.6;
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
  const numeric = (vals: string[]) => vals.filter((v) => parseAmount(v) != null).length / vals.length >= 0.6;
  const digits = (vals: string[]) => vals.filter((v) => /\d/.test(v)).length / vals.length >= 0.6;
  // "QTY (CTNS)" counts cartons: the quantity is the other column when there is one.
  const qtyColumn = findColumn(new RegExp(`^(?!.*(${PACKAGES_HEADER_RE.source})).*(${QTY_HEADER_RE.source})`, "i"), digits) ?? findColumn(QTY_HEADER_RE, digits);
  const weightColumn = (re: RegExp, not: RegExp) => findColumn(new RegExp(`^(?!.*(${not.source})).*(${re.source})`, "i"), numeric);
  const netColumn = weightColumn(NET_HEADER_RE, GROSS_HEADER_RE);
  const grossColumn = weightColumn(GROSS_HEADER_RE, NET_HEADER_RE);
  let packagesColumn: number | null = null;
  for (let i = 0; hasHeader && i < colCount && packagesColumn === null; i++) {
    const h = headerOf(i);
    if ([defaultColumn, hsColumn, qtyColumn, netColumn, grossColumn].includes(i) || NUMBERING_RE.test(h) || !PACKAGES_HEADER_RE.test(h)) continue;
    const vals = valuesOf(i);
    if (vals.length > 0 && numeric(vals)) packagesColumn = i;
  }
  const unitColumn = findColumn(UNIT_HEADER_RE, (vals) => vals.every((v) => v.length <= 12));
  const originColumn = findColumn(ORIGIN_HEADER_RE, (vals) => vals.every((v) => v.length <= 24));
  const amountColumn = findColumn(AMOUNT_HEADER_RE, numeric);
  const priceColumn = findColumn(PRICE_HEADER_RE, numeric);
  const moneyColumns = [amountColumn, priceColumn].filter((i) => i != null);
  const currency = moneyColumns.length
    ? currencyIn([...moneyColumns.map(headerOf), ...moneyColumns.flatMap((i) => valuesOf(i).slice(0, 5)), ...all.slice(0, start).flat()].join("\n"))
    : null;

  const sheet: ParsedSheet = {
    fileName: name,
    sheetName: table.sheetName ?? null,
    rows: padded,
    rowNumbers: table.numbered === false ? null : filled.slice(start).map((r) => r.n),
    before: all.slice(0, start),
    broken: hasBrokenLetters(all.flat().join("\n")),
    pages: table.pages ?? null,
    columns,
    defaultColumn,
    unsureColumn,
    defaultSkipHeader: hasHeader,
    hsColumn,
    attributeColumns: attributeColumns.filter((c) => c !== originColumn && c !== unitColumn),
    detailColumns,
    qtyColumn,
    unitColumn,
    originColumn,
    amountColumn,
    priceColumn,
    currency,
    netColumn,
    grossColumn,
    packagesColumn,
    netScale: weightScale(netColumn == null ? "" : headerOf(netColumn)),
    grossScale: weightScale(grossColumn == null ? "" : headerOf(grossColumn)),
  };
  const count = rowKinds(sheet, defaultColumn, hasHeader).filter((k) => k === "item").length;
  if (count === 0) throw new FileError("Файлаас барааны нэр олдсонгүй.");
  if (count > MAX_LINES) throw new FileError(`Файлд ${count} бараа байна. Нэг удаад ${MAX_LINES} хүртэл бараа оруулна. Файлаа хувааж оруулна уу.`);
  return sheet;
}

type RowKind = "header" | "item" | "no-description" | "other";

/** Which rows are products. Totals, and single-cell notes under them (bank details, signatures), are not. */
function rowKinds(sheet: ParsedSheet, column: number, skipHeader: boolean): RowKind[] {
  let afterTotal = false;
  return sheet.rows.map((r, i) => {
    if (skipHeader && i === 0) return "header";
    const desc = (r[column] ?? "").trim();
    const filled = r.filter(Boolean).length;
    if (r.some((c) => TOTAL_RE.test(c)) && (!desc || TOTAL_RE.test(desc))) {
      afterTotal = true;
      return "other";
    }
    if (afterTotal && r.length > 1 && filled === 1) return "other";
    if (desc) return "item";
    return filled > 1 ? "no-description" : "other";
  });
}

/** Things the clerk should know about the file before classifying. Empty when all is well. */
export function sheetNotes(sheet: ParsedSheet, column: number, skipHeader: boolean): string[] {
  const kinds = rowKinds(sheet, column, skipHeader);
  const rowsOf = (kind: RowKind) => kinds.flatMap((k, i) => (k === kind ? [sheet.rowNumbers?.[i] ?? i] : []));
  const notes: string[] = [];
  if (sheet.broken)
    notes.push("Файл доторх зарим үсэг (ө, ү г.м.) эвдэрсэн байна. Excel дээр «CSV UTF-8» эсвэл .xlsx болгож хадгалаад дахин оруулна уу.");
  if (sheet.unsureColumn && column === sheet.defaultColumn)
    notes.push(`Барааны нэр бичсэн багана тодорхойгүй тул «${sheet.columns[column].label}»-ийг сонголоо. Зөв эсэхийг шалгана уу.`);
  if (sheet.pages) notes.push(`PDF ${sheet.pages[1]} хуудастай. Зөвхөн эхний ${sheet.pages[0]} хуудсыг уншлаа.`);
  const missing = rowsOf("no-description");
  if (missing.length) notes.push(`${missing.length} мөрөнд барааны нэр байхгүй тул орхилоо. Мөрийн дугаар: ${numberList(missing)}.`);
  return notes;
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
  const kinds = rowKinds(sheet, column, skipHeader);
  return sheet.rows.flatMap((r, i) => {
    if (kinds[i] !== "item") return [];
    const desc = r[column].trim();
    const extra = details.map((i) => (r[i] ?? "").trim()).filter(Boolean);
    const cell = (i: number | null) => (i == null ? null : (r[i] ?? "").trim() || null);
    let qty = cell(sheet.qtyColumn);
    let unit = cell(sheet.unitColumn);
    if (qty && !unit) [qty, unit] = splitQty(qty);
    const price = parseAmount(cell(sheet.priceColumn));
    const count = parseAmount(qty);
    const amount = cell(sheet.amountColumn) ?? (price != null && count != null ? String(Math.round(price * count * 100) / 100) : null);
    const packages = parseAmount(cell(sheet.packagesColumn ?? null));
    const weight = (col: number | null | undefined, scale: WeightScale | undefined) => {
      const v = parseAmount(cell(col ?? null));
      const { factor, per } = scale ?? { factor: 1, per: "line" };
      const times = per === "package" ? packages : per === "piece" ? count : 1;
      return v == null || times == null ? null : Math.round(v * times * factor * 1000) / 1000;
    };
    const net = weight(sheet.netColumn, sheet.netScale);
    const gross = weight(sheet.grossColumn, sheet.grossScale);
    const weights = net != null || gross != null || packages != null ? { net, gross, packages } : {};
    return [
      {
        line: extra.length ? `${desc} (${extra.join(", ")})` : desc,
        hs: hsColumn == null ? null : supplierHs6(r[hsColumn] ?? ""),
        info: { cell: desc, qty, unit, origin: cell(sheet.originColumn), amount, ...weights },
      },
    ];
  });
}
