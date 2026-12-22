// A price quote for a client: their products, the taxes and the total cost, from the same tax engine as invoices.
import type { ClassifyResult } from "./api";
import type { Flag } from "./border";
import type { Seller } from "./company";
import { daysLeft } from "./due";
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

/** One product as the quote shows it. It is kept as it was sent, whatever the rates do later. */
export type SheetLine = {
  name: string;
  qty: string;
  /** The code's declaration unit, e.g. "PCS". */
  unit: string | null;
  price: string;
  code: string;
  nat: string | null;
  /** A declarant still has to look at the code. */
  check: boolean;
  flags: Flag[];
  /** MNT. All null while something is missing, and then `gap` says what. */
  value: number | null;
  duty: number | null;
  vat: number | null;
  other: number | null;
  total: number | null;
  gap: string | null;
};
export type Sheet = { lines: SheetLine[]; currency: string; /** MNT. */ fee: number; /** What a certificate of origin would save. */ saves: number; /** Whose exchange rates these are. */ fxDate: string; /** Who made it, as they were when it was sent. Drafts and older quotes have none. */ seller?: Seller };

export type QuoteTotals = { value: number; taxes: number; fee: number; grand: number; missing: number };

/** Goods with taxes, plus the company's own fee, all in MNT. Lines without taxes are not counted. */
export function sheetTotals(s: Pick<Sheet, "lines" | "fee">): QuoteTotals {
  const done = s.lines.filter((l) => l.total != null);
  const value = done.reduce((n, l) => n + (l.value ?? 0), 0);
  const taxes = done.reduce((n, l) => n + l.total!, 0);
  return { value, taxes, fee: s.fee, grand: value + taxes + s.fee, missing: s.lines.length - done.length };
}

export const feeOf = (text: string) => Math.max(0, parseAmount(text) ?? 0);

/** What was typed and picked, to open a draft again. `results`: the AI's answers by product name (keyOf). */
export type QuoteInput = { lines: QuoteLine[]; currency: string; freight: string; fee: string; certificate: boolean; results: Record<string, ClassifyResult>; picks: Record<string, string> };

export const keyOf = (name: string) => name.trim().toLowerCase();

/** An answer without what a quote never shows: other candidates and the way the AI got there. */
export function slim(r: ClassifyResult): ClassifyResult {
  const top = r.search_top ?? r.candidates[0]?.hs6 ?? null;
  const out: ClassifyResult = { ...r, search_top: top, candidates: r.candidates.filter((c) => c.hs6 === r.code || c.hs6 === top) };
  for (const k of ["steps", "notes_used", "confidence_signals", "quick_replies"] as const) delete out[k];
  return out;
}

export const QUOTE_STATUSES = ["draft", "sent", "accepted", "declined"] as const;
export type QuoteStatus = (typeof QUOTE_STATUSES)[number];
export const QUOTE_LABEL: Record<QuoteStatus, string> = { draft: "Ноорог", sent: "Илгээсэн", accepted: "Зөвшөөрсөн", declined: "Татгалзсан" };
export const isQuoteStatus = (v: unknown): v is QuoteStatus => (QUOTE_STATUSES as readonly unknown[]).includes(v);

export type QuoteSummary = {
  id: string;
  number: string;
  status: QuoteStatus;
  clientId: string | null;
  clientName: string;
  createdBy: string;
  createdByName: string;
  /** MNT, as the quote says. */
  total: number;
  products: number;
  days: number;
  /** Days, once it was sent: "2026-12-22". */
  issuedOn: string | null;
  validUntil: string | null;
  shipmentId: string | null;
  createdAt: string;
  updatedAt: string;
};
export type QuoteDetail = QuoteSummary & { input: QuoteInput; sheet: Sheet };

/** Sent, unanswered, and past its last day. */
export const expired = (x: Pick<QuoteSummary, "status" | "validUntil">, now: number) => x.status === "sent" && !!x.validUntil && daysLeft(x.validUntil, now) < 0;

const pad = (n: number) => String(n).padStart(2, "0");

/** "ҮС-20261221-K7Q2": the date and four random characters. */
export function quoteNumber(d: Date, random: () => number = Math.random): string {
  const abc = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  const tail = Array.from({ length: 4 }, () => abc[Math.floor(random() * abc.length)]).join("");
  return `ҮС-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${tail}`;
}
