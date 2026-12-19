// Import tax rates of an 8-digit code, from a dated copy of gaali.mn's rate table (python -m training.tariff).
// Looking one up sends nothing anywhere.
import table from "./tariff.json" with { type: "json" };

/** mfn: the usual customs duty. jp, eaeu, apta: lower duty for goods with a certificate of origin. */
export type RateKind = "mfn" | "vat" | "excise" | "fuel" | "jp" | "eaeu" | "apta";

export type Rate = {
  /** Percent of the customs value, or MNT per declaration unit for excise and fuel. */
  value: number;
  /** gaali.mn lists this second rate for the same tax as valid too. */
  other?: number;
  /** When the last rate ended, if gaali.mn has no newer one. */
  expired?: string;
};

/** Kind, value, first day, last day, first month, last month. 0 or missing: no limit. The latest decision comes first. */
type Raw = [kind: RateKind, value: number, from?: string | 0, to?: string | 0, fromMonth?: number, toMonth?: number];

/** The day the rates were copied. */
export const TARIFF_DATE: string = table.date;
/** Customs exchange rates of that day: MNT for one unit of each currency. */
export const SAVED_FX: Record<string, number> = table.fx;

let index: Map<string, Raw[]> | null = null;

function rawRates(code: string): Raw[] | undefined {
  index ??= new Map(
    (table.groups as unknown as [Raw[], string][]).flatMap(([rates, codes]) =>
      (codes.match(/\d{8}/g) ?? []).map((c): [string, Raw[]] => [c, rates]),
    ),
  );
  return index.get(code);
}

export function isoDay(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** The rate in force on a day, or null when the code does not have this tax. */
export function rateOf(code: string, kind: RateKind, on = new Date()): Rate | null {
  const day = isoDay(on);
  const month = on.getMonth() + 1;
  const rows = (rawRates(code) ?? []).filter((r) => r[0] === kind);
  const live = rows.filter(
    ([, , from, to, m1, m2]) => (!from || from <= day) && (!to || to >= day) && (!m1 || !m2 || (m1 <= month && month <= m2)),
  );
  if (live.length) {
    const other = live.find((r) => r[1] !== live[0][1]);
    return other ? { value: live[0][1], other: other[1] } : { value: live[0][1] };
  }
  const past = rows.find(([, , , to]) => to && to < day);
  return past ? { value: past[1], expired: past[3] as string } : null;
}

/** True when choosing between these 8-digit codes does not change any tax. */
export function sameRates(codes: string[]): boolean {
  const all = codes.map(rawRates);
  return all.length > 0 && all.every((r) => r && r === all[0]);
}
