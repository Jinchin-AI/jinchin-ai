// Figures for the shipment dashboard, all from the invoice's own rows and tax sums.
import { FLAG_HINT, FLAG_LABEL, FLAGS, type Flag } from "./border";
import { TAX_NAME, type CostSum, type RowCost, type TaxKind } from "./cost";
import { countryName } from "./origin";
import { codeFlags, type Row } from "./rows";

export type KindBar = { kind: TaxKind; name: string; amount: number; share: number };

/** Taxes by kind, largest first, only the ones that apply. */
export function taxByKind(total: CostSum): KindBar[] {
  return (Object.keys(total.taxes) as TaxKind[])
    .map((kind) => ({ kind, name: TAX_NAME[kind], amount: total.taxes[kind], share: total.total > 0 ? total.taxes[kind] / total.total : 0 }))
    .filter((k) => k.amount >= 1)
    .sort((a, b) => b.amount - a.amount);
}

export type ProductBar = {
  index: number;
  name: string;
  code: string;
  tax: number;
  value: number;
  /** Taxes as a share of the customs value. */
  rate: number;
  parts: { kind: TaxKind; name: string; amount: number }[];
};

/** Products by total tax, largest first; the rest summed. */
export function taxByProduct(rows: Row[], costs: RowCost[], limit = 8): { top: ProductBar[]; rest: { n: number; tax: number } } {
  const all: ProductBar[] = [];
  costs.forEach((c, index) => {
    if (c.state !== "done" || c.cost.total == null) return;
    all.push({
      index,
      name: rows[index]?.source ?? "",
      code: c.code,
      tax: c.cost.total,
      value: c.cost.value,
      rate: c.cost.value > 0 ? c.cost.total / c.cost.value : 0,
      parts: c.cost.taxes.filter((t) => (t.amount ?? 0) >= 1).map((t) => ({ kind: t.kind, name: TAX_NAME[t.kind], amount: t.amount ?? 0 })),
    });
  });
  all.sort((a, b) => b.tax - a.tax);
  const rest = all.slice(limit);
  return { top: all.slice(0, limit), rest: { n: rest.length, tax: rest.reduce((s, p) => s + p.tax, 0) } };
}

export type Missing = { code: number; rates: number; value: number };

/** Why some products are not in the sums. */
export function missingOf(costs: RowCost[]): Missing {
  const out: Missing = { code: 0, rates: 0, value: 0 };
  for (const c of costs) {
    if (c.state === "code") out.code++;
    else if (c.state === "rates") out.rates++;
    else if (c.state === "value" || (c.state === "done" && c.cost.total == null)) out.value++;
  }
  return out;
}

export type Requirement = { flag: Flag; label: string; hint: string; items: { index: number; name: string }[] };

/** What customs asks for, with the products it applies to. */
export function requirementsOf(rows: Row[]): Requirement[] {
  return FLAGS.map((flag) => ({
    flag,
    label: FLAG_LABEL[flag],
    hint: FLAG_HINT[flag],
    items: rows.flatMap((r, index) => (codeFlags(r.result, r.code, r.nat).includes(flag) ? [{ index, name: r.source }] : [])),
  })).filter((q) => q.items.length > 0);
}

export type OriginBar = { origin: string; name: string; n: number; value: number; share: number; saves: number };

/** Customs value by country of origin, from the products whose value is known. */
export function originsOf(costs: RowCost[]): OriginBar[] {
  const by = new Map<string, OriginBar>();
  let all = 0;
  for (const c of costs) {
    if (c.state !== "done") continue;
    const key = c.origin ?? "";
    const o = by.get(key) ?? { origin: key, name: key ? countryName(key) : "Тодорхойгүй", n: 0, value: 0, share: 0, saves: 0 };
    o.n++;
    o.value += c.cost.value;
    if (c.cost.deal && !c.cost.deal.applied) o.saves += c.cost.deal.saves;
    by.set(key, o);
    all += c.cost.value;
  }
  return [...by.values()].map((o) => ({ ...o, share: all > 0 ? o.value / all : 0 })).sort((a, b) => b.value - a.value);
}
