// What an 8-digit code means at the border (from gaali.mn's declaration form) and the unit it is declared in.
import type { NatCode } from "./api";

export type Flag = "licence" | "barcode" | "lab" | "excise";

const ORDER: Flag[] = ["licence", "barcode", "lab", "excise"];

export const FLAG_LABEL: Record<Flag, string> = {
  licence: "Лиценз",
  barcode: "Бар код",
  lab: "Лаб. дүгнэлт",
  excise: "Онцгой татвар",
};

export const FLAG_HINT: Record<Flag, string> = {
  licence: "Мэдүүлэгт лицензийн дугаар бичнэ",
  barcode: "Мэдүүлэгт барааны бар код бичнэ",
  lab: "Гаалийн лабораторийн дүгнэлт шаардлагатай",
  excise: "Онцгой албан татвар ногдуулна",
};

function has(n: NatCode, f: Flag): boolean {
  if (f === "licence") return n.gs_license;
  if (f === "barcode") return n.gs_required;
  if (f === "lab") return n.lab_required;
  return (n.tax_types ?? []).includes("IMPORT_EXCISE_DUTY");
}

/** Flags of the given 8-digit codes; with several codes, any that one of them carries. */
export function flagsOf(nats: NatCode[]): Flag[] {
  return ORDER.filter((f) => nats.some((n) => has(n, f)));
}

export function sameFlags(a: Flag[], b: Flag[]): boolean {
  return a.length === b.length && a.every((f) => b.includes(f));
}

/** Flags that only one of the two codes carries. */
export function flagDiff(a: Flag[], b: Flag[]): Flag[] {
  return ORDER.filter((f) => a.includes(f) !== b.includes(f));
}

// Asia-Pacific Trade Agreement members (preferential duty with a certificate of origin).
const APTA_MEMBERS = new Set(["BD", "CN", "IN", "KR", "LA", "LK", "MN"]);
const COUNTRY_ALIAS: Record<string, string> = {
  CHINA: "CN", "КНР": "CN", "ХЯТАД": "CN", "中国": "CN",
  KOREA: "KR", "SOUTH KOREA": "KR", "СОЛОНГОС": "KR", "БНСУ": "KR",
  INDIA: "IN", "ЭНЭТХЭГ": "IN", BANGLADESH: "BD", LAOS: "LA", "SRI LANKA": "LK",
};

/** True when the code has APTA preference and the origin (if known) is a member. */
export function aptaApplies(nats: NatCode[], origin: string | null | undefined): boolean {
  if (!nats.some((n) => (n.tax_types ?? []).includes("APTA"))) return false;
  if (!origin) return true;
  const o = origin.trim().toUpperCase();
  return APTA_MEMBERS.has(COUNTRY_ALIAS[o] ?? o);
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
