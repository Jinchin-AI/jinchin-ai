// What an 8-digit code means at the border (from gaali.mn's declaration form) and the unit it is declared in.
import type { NatCode } from "./api";
import { rateOf } from "./tariff";

export type Flag = "licence" | "barcode" | "lab" | "excise" | "fuel";

/** In the order they are shown. */
export const FLAGS: Flag[] = ["licence", "barcode", "lab", "excise", "fuel"];

export const FLAG_LABEL: Record<Flag, string> = {
  licence: "Лиценз",
  barcode: "Бар код",
  lab: "Лаб. дүгнэлт",
  excise: "Онцгой татвар",
  fuel: "Түлшний татвар",
};

export const FLAG_HINT: Record<Flag, string> = {
  licence: "Мэдүүлэгт лицензийн дугаар бичнэ",
  barcode: "Мэдүүлэгт барааны бар код бичнэ",
  lab: "Гаалийн лабораторийн дүгнэлт шаардлагатай",
  excise: "Онцгой албан татвар ногдоно",
  fuel: "Автобензин, дизелийн түлшний албан татвар ногдоно",
};

function has(n: NatCode, f: Flag): boolean {
  if (f === "licence") return n.gs_license;
  if (f === "barcode") return n.gs_required;
  if (f === "lab") return n.lab_required;
  // Not from `tax_types`: gaali.mn's list names an excise for 393 codes that have none, e.g. smartphones.
  return !!rateOf(n.code, f);
}

/** Flags of the given 8-digit codes; with several codes, any that one of them carries. */
export function flagsOf(nats: NatCode[]): Flag[] {
  return FLAGS.filter((f) => nats.some((n) => has(n, f)));
}

/** Flags that only one of the two codes carries. */
export function flagDiff(a: Flag[], b: Flag[]): Flag[] {
  return FLAGS.filter((f) => a.includes(f) !== b.includes(f));
}

const UNIT_LABEL: Record<string, string> = {
  KG: "кг", KGM: "кг", U: "ширхэг", "2U": "хос", PR: "хос", M2: "м²", M3: "м³", L: "литр", mL: "мл", M: "метр",
  DTM: "центнер", NX: "мянган ширхэг",
};

export function unitLabel(code: string | null | undefined): string {
  return code ? (UNIT_LABEL[code] ?? code) : "";
}

const UNIT_BY: Record<string, string> = {
  KG: "кг-аар", KGM: "кг-аар", U: "ширхгээр", "2U": "хосоор", PR: "хосоор", M2: "м²-ээр", M3: "м³-ээр", L: "литрээр",
  mL: "мл-ээр", M: "метрээр", DTM: "центнерээр", NX: "мянган ширхгээр",
};

/** "кг-аар", "ширхгээр": the unit in the instrumental case, for "count it in ..." sentences. */
export function unitBy(code: string | null | undefined): string {
  return code ? (UNIT_BY[code] ?? `${code} нэгжээр`) : "";
}

const SAME: Record<string, string> = { KGM: "KG", PR: "2U" };
const canon = (u: string) => SAME[u] ?? u;

const INVOICE_UNITS: [RegExp, string][] = [
  [/^(kgs?|kilo(gram)?s?|кг|килограмм)$/i, "KG"],
  [/^(pcs?|pieces?|ea|each|units?|nos?|шт|ш|ширхэг|ширх)$/i, "U"],
  [/^(pairs?|prs|хос)$/i, "2U"],
  [/^(m2|sq\.? ?m|sqm|м2|m²|м²)$/i, "M2"],
  [/^(m3|cbm|м3|m³|м³)$/i, "M3"],
  [/^(l|ltrs?|lit(er|re)s?|литр|л)$/i, "L"],
  [/^(ml|мл)$/i, "mL"],
  [/^(m|mtrs?|met(er|re)s?|метр)$/i, "M"],
];

/** Declaration unit code for an invoice unit ("PCS" -> "U"), or null if it is a package or unknown (BAG, CTN, SET). */
export function invoiceUnit(raw: string | null | undefined): string | null {
  const u = (raw ?? "").trim().replace(/\.$/, "");
  if (!u) return null;
  for (const [re, code] of INVOICE_UNITS) if (re.test(u)) return code;
  return null;
}

/** The unit the declaration needs for these 8-digit codes, if they agree on one. */
export function requiredUnit(nats: NatCode[]): string | null {
  const units = [...new Set(nats.map((n) => n.measure).filter((m): m is string => !!m).map(canon))];
  return units.length === 1 ? units[0] : null;
}

/** "ok" when the invoice already counts in the declaration unit, "convert" when the clerk must give the quantity again. */
export function unitStatus(required: string | null, raw: string | null | undefined): "ok" | "convert" | "none" {
  if (!required || !raw) return "none";
  const mapped = invoiceUnit(raw);
  return mapped && canon(mapped) === required ? "ok" : "convert";
}
