// Packing list: weights and packages of each product, matched to the invoice, and where the two papers disagree.
// Read and compared in the browser; weights and quantities are never sent.
import { invoiceUnit } from "./border";
import { dice, memoryKey, tokens } from "./memory";
import { parseAmount } from "./money";
import type { Row } from "./rows";
import type { InvoiceItem } from "./spreadsheet";

/** One product line of the packing list. Weights are for the whole line, in kg. */
export type PackLine = { name: string; qty: string | null; unit: string | null; net: number | null; gross: number | null; packages: number | null };

/** What the packing list says about one invoice product, summed over its lines. */
export type RowPack = {
  net: number | null;
  gross: number | null;
  packages: number | null;
  qty: number | null;
  unit: string | null;
  /** The packing list's own names for it. */
  names: string[];
  /** Matched by position, because the names differ (another language, say). */
  byOrder: boolean;
};

/** The packing list of the invoice being worked on. */
export type Packing = {
  fileName: string;
  /** Lines read from the file. */
  lines: number;
  /** Lines that belong to no invoice product. */
  extra: PackLine[];
};

export function packLines(items: InvoiceItem[]): PackLine[] {
  return items.map(({ info }) => ({
    name: info.cell,
    qty: info.qty,
    unit: info.unit,
    net: info.net ?? null,
    gross: info.gross ?? null,
    packages: info.packages ?? null,
  }));
}

/** From this similarity on, two names are the same product. */
export const SAME_NAME = 0.5;

/** For each packing line, the invoice product it belongs to, or null. One product may have several lines (two lots). */
export function matchLines(names: string[], lines: PackLine[]): { owner: (number | null)[]; byOrder: boolean[] } {
  const a = names.map((n) => ({ key: memoryKey(n), words: tokens(n) }));
  const b = lines.map((l) => ({ key: memoryKey(l.name), words: tokens(l.name) }));
  const sim = (i: number, j: number) => (a[i].key && a[i].key === b[j].key ? 1 : dice(a[i].words, b[j].words));
  // Where line j would sit on the invoice, to choose between equal names.
  const at = (j: number) => (lines.length > 1 ? (j * (names.length - 1)) / (lines.length - 1) : 0);
  const owner = lines.map((_, j) => {
    let best: number | null = null;
    let score = -1;
    for (let i = 0; i < names.length; i++) {
      const s = sim(i, j);
      if (s < SAME_NAME) continue;
      const closer = best !== null && Math.abs(i - at(j)) < Math.abs(best - at(j));
      if (s > score + 1e-9 || (Math.abs(s - score) <= 1e-9 && closer)) {
        best = i;
        score = s;
      }
    }
    return best;
  });
  // No name matches at all (the list is in another language), same number of lines: pair them in order.
  // Never for a few leftovers: a charger and a cable are not one product, and a missed difference costs more than a look.
  const byOrder = lines.map(() => names.length === lines.length && owner.every((o) => o === null));
  return { owner: byOrder.some(Boolean) ? lines.map((_, j) => j) : owner, byOrder };
}

const round = (n: number) => Math.round(n * 1000) / 1000;
/** The sum, or null when any part is unknown. */
const total = (xs: (number | null)[]) => (xs.length === 0 || xs.some((x) => x == null) ? null : round(xs.reduce<number>((s, x) => s + (x ?? 0), 0)));
/** "PCS", "pcs." and "pieces" are one unit; "ctns" and "ctn" another. */
const unitKey = (u: string | null | undefined) => (u?.trim() ? (invoiceUnit(u) ?? u.trim().toLowerCase().replace(/\.$/, "").replace(/s$/, "")) : "");

/** The packing list read against the invoice products, by name. */
export function packRows(names: string[], lines: PackLine[]): { packs: (RowPack | null)[]; extra: PackLine[] } {
  const { owner, byOrder } = matchLines(names, lines);
  const packs = names.map((_, i): RowPack | null => {
    const mine = lines.flatMap((l, j) => (owner[j] === i ? [{ l, j }] : []));
    if (mine.length === 0) return null;
    const units = new Set(mine.map(({ l }) => unitKey(l.unit)));
    return {
      net: total(mine.map(({ l }) => l.net)),
      gross: total(mine.map(({ l }) => l.gross)),
      packages: total(mine.map(({ l }) => l.packages)),
      qty: units.size === 1 ? total(mine.map(({ l }) => parseAmount(l.qty))) : null,
      unit: units.size === 1 ? mine[0].l.unit : null,
      names: [...new Set(mine.map(({ l }) => l.name))],
      byOrder: mine.some(({ j }) => byOrder[j]),
    };
  });
  return { packs, extra: lines.filter((_, j) => owner[j] === null) };
}

/** The packing list's figures on the invoice rows. */
export function withPacks(rows: Row[], packs: (RowPack | null)[]): Row[] {
  return rows.map((r, i) => ({ ...r, pack: packs[i] ?? null }));
}

/** The rows as they were before any packing list. */
export function withoutPacks(rows: Row[]): Row[] {
  return rows.map((r) => ({ ...r, pack: undefined }));
}

export type Weights = { net: number | null; gross: number | null; packages: number | null };

/** Weights and packages of a product: the packing list's, else the invoice's own columns. Null when neither has any. */
export function weightsOf(row: Row): Weights | null {
  const p = row.pack;
  const l = row.line;
  const w = { net: p?.net ?? l?.net ?? null, gross: p?.gross ?? l?.gross ?? null, packages: p?.packages ?? l?.packages ?? null };
  return w.net == null && w.gross == null && w.packages == null ? null : w;
}

/** The two papers give different quantities for the product. Null when they agree or count in different units. */
export function qtyDiff(row: Row): { invoice: number; list: number; unit: string | null } | null {
  const p = row.pack;
  const mine = parseAmount(row.line?.qty);
  if (!p || p.qty == null || mine == null) return null;
  const [a, b] = [unitKey(row.line?.unit), unitKey(p.unit)];
  if (a && b && a !== b) return null; // "100 sets" against "20 ctns"
  return Math.abs(mine - p.qty) > 1e-9 * Math.max(1, mine) ? { invoice: mine, list: p.qty, unit: p.unit ?? row.line?.unit ?? null } : null;
}

/** Net above gross: a mistake on the paper. */
export function netAboveGross(w: Weights | null): boolean {
  return !!w && w.net != null && w.gross != null && w.net > w.gross + 1e-9;
}

/** Totals for the shipment, over the products whose figure is known. `missing`: products without one. */
export function packTotals(rows: Row[], extra: PackLine[] = []): { net: number; gross: number; packages: number; missing: number } {
  const all = [...rows.map(weightsOf), ...extra.map((l) => ({ net: l.net, gross: l.gross, packages: l.packages }))];
  const sum = (k: keyof Weights) => round(all.reduce((s, w) => s + (w?.[k] ?? 0), 0));
  return { net: sum("net"), gross: sum("gross"), packages: sum("packages"), missing: rows.filter((r) => weightsOf(r)?.net == null).length };
}

/** "1,234.5" */
export function kgText(n: number): string {
  return n.toLocaleString("en-US", { maximumFractionDigits: 3 });
}
