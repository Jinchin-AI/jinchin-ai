// Landed-cost estimate: customs value plus duty, excise, fuel tax and VAT.
// Calculated in the browser. Values, freight and origins are never sent or saved.
import { unitLabel } from "./border";
import { parseAmount, percent } from "./money";
import { originCode, preferences, type Preference } from "./origin";
import { declQuantity, natsFor, type Row } from "./rows";
import { isoDay, rateOf, sameRates } from "./tariff";

/**
 * Extra excise on expensive passenger cars: 33% of the customs value above 360 million MNT per car.
 * In force since 2026-08-10 (change to the excise law of 2026-06-26). gaali.mn's rate table does not show it.
 */
export const LUXURY_CAR = { from: "2026-08-10", over: 360_000_000, percent: 33 };

export type TaxKind = "duty" | "excise" | "luxury" | "fuel" | "vat";

export const TAX_NAME: Record<TaxKind, string> = {
  duty: "Гаалийн татвар",
  excise: "Онцгой албан татвар",
  luxury: "Онцгой татвар, 360 сая₮-өөс дээш хэсэгт",
  fuel: "Түлшний албан татвар",
  vat: "НӨАТ",
};

export type Tax = {
  kind: TaxKind;
  /** Percent, or MNT per declaration unit. */
  rate: number;
  perUnit: boolean;
  /** MNT; null while the quantity is unknown. */
  amount: number | null;
};

export type Cost = {
  value: number;
  taxes: Tax[];
  /** All taxes, and the customs value with them. Null while a quantity is missing. */
  total: number | null;
  landed: number | null;
  /** A lower duty this origin can get with a certificate, and how much it saves with VAT. */
  deal: (Preference & { saves: number; applied: boolean }) | null;
  notes: string[];
};

export type CostInput = {
  /** 8-digit code. */
  code: string;
  /** Customs value (goods + freight + insurance) of the whole line, MNT. */
  value: number;
  /** In the declaration unit of the code. */
  qty: number | null;
  origin: string | null;
  /** There is a certificate of origin, so the lower duty applies. */
  certificate: boolean;
  on?: Date;
};

/** Null when gaali.mn's table has no duty or VAT for the code. */
export function costOf({ code, value, qty, origin, certificate, on = new Date() }: CostInput): Cost | null {
  const usual = rateOf(code, "mfn", on);
  const vat = rateOf(code, "vat", on);
  if (!usual || !vat) return null;
  const excise = rateOf(code, "excise", on);
  const fuel = rateOf(code, "fuel", on);
  const best = origin ? preferences(code, origin, on).sort((a, b) => a.rate - b.rate)[0] : undefined;
  const applied = !!best && certificate;

  const ofValue = (kind: TaxKind, rate: number, base: number | null): Tax => ({ kind, rate, perUnit: false, amount: base == null ? null : (base * rate) / 100 });
  const ofUnits = (kind: TaxKind, rate: number): Tax => ({ kind, rate, perUnit: true, amount: qty == null ? null : qty * rate });

  const taxes = [ofValue("duty", applied ? best.rate : usual.value, value)];
  if (excise) taxes.push(ofUnits("excise", excise.value));
  if (excise && code.startsWith("8703") && isoDay(on) >= LUXURY_CAR.from) {
    const above = value <= LUXURY_CAR.over ? 0 : qty ? Math.max(0, value - qty * LUXURY_CAR.over) : null;
    if (above !== 0) taxes.push(ofValue("luxury", LUXURY_CAR.percent, above));
  }
  if (fuel) taxes.push(ofUnits("fuel", fuel.value));

  // VAT is charged on the customs value together with the other import taxes.
  const before = sum(taxes.map((t) => t.amount));
  taxes.push(ofValue("vat", vat.value, before == null ? null : value + before));
  const total = sum(taxes.map((t) => t.amount));

  return {
    value,
    taxes,
    total,
    landed: total == null ? null : value + total,
    deal: best ? { ...best, applied, saves: ((value * (usual.value - best.rate)) / 100) * (1 + vat.value / 100) } : null,
    notes: rateNotes(code, on),
  };
}

function sum(list: (number | null)[]): number | null {
  return list.reduce<number | null>((total, n) => (total == null || n == null ? null : total + n), 0);
}

/** "Гааль 5%", "Онцгой 4,000,000₮/ширхэг": the taxes of a code, without any amounts. */
export function rateLabels(code: string, measure: string | null | undefined, on = new Date()): { name: string; rate: string }[] {
  const unit = unitLabel(measure);
  const ofUnits = (n: number) => `${n.toLocaleString("en-US")}₮${unit && `/${unit}`}`;
  const parts = [
    { name: "Гааль", rate: rateOf(code, "mfn", on), text: percent },
    { name: "Онцгой", rate: rateOf(code, "excise", on), text: ofUnits },
    { name: "Түлшний", rate: rateOf(code, "fuel", on), text: ofUnits },
    { name: "НӨАТ", rate: rateOf(code, "vat", on), text: percent },
  ];
  return parts.flatMap(({ name, rate, text }) => (rate ? [{ name, rate: text(rate.value) }] : []));
}

/** What the clerk should check about the rates themselves. */
export function rateNotes(code: string, on = new Date()): string[] {
  const usual = rateOf(code, "mfn", on);
  const notes: string[] = [];
  if (usual?.other != null)
    notes.push(`gaali.mn дээр гаалийн татварын ${usual.value}% ба ${usual.other}% гэсэн хоёр хувь зэрэг хүчинтэй байна. Сүүлд тогтоосон ${usual.value}%-иар тооцлоо.`);
  for (const kind of ["mfn", "vat", "excise", "fuel"] as const) {
    const ended = rateOf(code, kind, on)?.expired;
    const name = TAX_NAME[kind === "mfn" ? "duty" : kind];
    if (ended) notes.push(`${name}${kind === "vat" ? "-ын" : "ын"} хувь хэмжээний хугацаа ${ended}-нд дууссан. Шинэ хувь хэмжээг gaali.mn дээрээс шалгана уу.`);
  }
  return notes;
}

/** What the clerk sets once for the whole invoice. Numbers are kept as typed. */
export type CostSettings = {
  currency: string | null;
  /** MNT for one unit of the currency, as typed. Null: the customs rate of the day. */
  fx: string | null;
  /** For lines whose origin the invoice does not say. */
  origin: string | null;
  certificate: boolean;
  /** Freight and insurance not yet in the prices, in the same currency. Spread over the lines by value. */
  freight: string;
};

export type RowCost =
  /** The 8-digit codes to choose from have different taxes. */
  | { state: "code" }
  /** gaali.mn has no rates for this code. */
  | { state: "rates" }
  /** No customs value, currency or exchange rate yet. */
  | { state: "value"; code: string; origin: string | null }
  | { state: "done"; code: string; origin: string | null; cost: Cost };

/** The line's value in the invoice currency: the clerk's figure, or the one on the invoice. */
export function lineValue(row: Row): number | null {
  return parseAmount(row.value ?? row.line?.amount);
}

/** The country the line comes from: the clerk's choice, the invoice's, or the one set for the whole invoice. */
export function rowOrigin(row: Row, fallback: string | null = null): string | null {
  return row.origin !== undefined ? row.origin || null : (originCode(row.line?.origin) ?? fallback);
}

/** The exchange rate to calculate with: the typed one, or the day's. */
export function fxOf(s: CostSettings, day: Record<string, number>): number | null {
  if (!s.currency) return null;
  return s.fx == null ? (day[s.currency] ?? null) : parseAmount(s.fx);
}

/** `day` holds the customs exchange rates of the day. */
export function rowCosts(rows: Row[], s: CostSettings, day: Record<string, number>, on = new Date()): RowCost[] {
  const values = rows.map(lineValue);
  const all = values.reduce<number>((n, v) => n + (v ?? 0), 0);
  const fx = fxOf(s, day);
  const lift = all > 0 ? 1 + (parseAmount(s.freight) ?? 0) / all : 1;
  return rows.map((row, i) => {
    const codes = row.nat ? [row.nat] : natsFor(row.result, row.code).map((n) => n.code);
    if (!codes.length || (codes.length > 1 && !sameRates(codes))) return { state: "code" };
    const code = codes[0];
    if (!rateOf(code, "mfn", on) || !rateOf(code, "vat", on)) return { state: "rates" };
    const origin = rowOrigin(row, s.origin);
    const value = values[i];
    if (!value || !fx) return { state: "value", code, origin };
    const cost = costOf({ code, value: value * lift * fx, qty: parseAmount(declQuantity(row).qty), origin, certificate: s.certificate, on });
    return cost ? { state: "done", code, origin, cost } : { state: "rates" };
  });
}

export type CostSum = {
  /** Lines counted in the sums, and the ones still missing something. */
  counted: number;
  missing: number;
  value: number;
  taxes: Record<TaxKind, number>;
  total: number;
  landed: number;
  /** What certificates of origin save on the counted lines, or would save when they are not applied yet. */
  saved: number;
  saves: number;
};

export function sumCosts(list: RowCost[]): CostSum {
  const out: CostSum = { counted: 0, missing: 0, value: 0, taxes: { duty: 0, excise: 0, luxury: 0, fuel: 0, vat: 0 }, total: 0, landed: 0, saved: 0, saves: 0 };
  for (const r of list) {
    if (r.state !== "done" || r.cost.total == null) {
      out.missing++;
      continue;
    }
    out.counted++;
    out.value += r.cost.value;
    for (const t of r.cost.taxes) out.taxes[t.kind] += t.amount ?? 0;
    out.total += r.cost.total;
    out.landed += r.cost.value + r.cost.total;
    if (r.cost.deal) out[r.cost.deal.applied ? "saved" : "saves"] += r.cost.deal.saves;
  }
  return out;
}
