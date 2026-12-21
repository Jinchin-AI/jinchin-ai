// A price quote for a client: their products, the taxes and the total cost, from the same tax engine as invoices.
import type { CostSum } from "./cost";
import { parseAmount } from "./money";
import type { LineInfo } from "./spreadsheet";

export type QuoteLine = { id: number; name: string; qty: string; price: string; origin: string };

export const emptyLine = (id: number): QuoteLine => ({ id, name: "", qty: "", price: "", origin: "" });

/** Lines with a product name, the ones to quote. */
export const filled = (lines: QuoteLine[]) => lines.filter((l) => l.name.trim());

/** Quantity × unit price, in the quote currency; null until both are given. */
export function lineAmount(l: Pick<QuoteLine, "qty" | "price">): number | null {
  const q = parseAmount(l.qty);
  const p = parseAmount(l.price);
  return q != null && p != null ? q * p : null;
}

/** What the tax engine reads from an invoice line. */
export function lineInfo(l: QuoteLine): LineInfo {
  const amount = lineAmount(l);
  return { cell: l.name.trim(), qty: l.qty.trim() || null, unit: null, origin: l.origin || null, amount: amount == null ? null : String(amount) };
}

export type QuoteTotals = { value: number; taxes: number; landed: number; fee: number; grand: number };

/** Goods with taxes (landed cost), plus the company's own fee, all in MNT. */
export function quoteTotals(total: CostSum, fee: string): QuoteTotals {
  const f = Math.max(0, parseAmount(fee) ?? 0);
  return { value: total.value, taxes: total.total, landed: total.landed, fee: f, grand: total.landed + f };
}

const pad = (n: number) => String(n).padStart(2, "0");
export const ymd = (d: Date) => `${d.getFullYear()}.${pad(d.getMonth() + 1)}.${pad(d.getDate())}`;

/** "ҮС-20261221-K7Q2": the date and four random characters. */
export function quoteNumber(d: Date, random: () => number = Math.random): string {
  const abc = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  const tail = Array.from({ length: 4 }, () => abc[Math.floor(random() * abc.length)]).join("");
  return `ҮС-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${tail}`;
}

export function validUntil(d: Date, days: number): Date {
  const out = new Date(d);
  out.setDate(out.getDate() + days);
  return out;
}
