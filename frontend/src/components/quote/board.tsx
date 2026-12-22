"use client";
// The company's quotes, to find one by customer, number or answer.

import Link from "next/link";
import { useState } from "react";
import { dueText, shortDay } from "@/lib/due";
import { mnt } from "@/lib/money";
import { expired, QUOTE_LABEL, QUOTE_STATUSES, type QuoteStatus, type QuoteSummary } from "@/lib/quote";
import { when } from "@/lib/when";

const TONE: Record<QuoteStatus, string> = { draft: "bg-ink/[0.06] text-ink/75", sent: "bg-ink/[0.06] text-ink/75", accepted: "bg-brand/10 text-brand-strong", declined: "bg-warn/10 text-warn" };
type State = QuoteStatus | "expired" | "made";
const VIEWS: { id: State | null; label: string }[] = [
  { id: null, label: "Бүгд" },
  ...QUOTE_STATUSES.map((id) => ({ id, label: QUOTE_LABEL[id] })),
  { id: "expired", label: "Хугацаа дууссан" },
  { id: "made", label: "Ачаа болсон" },
];

export function QuoteTag({ q, now }: { q: QuoteSummary; now: number }) {
  const late = expired(q, now);
  return <span className={`inline-block rounded-full px-2.5 py-1 text-xs font-semibold whitespace-nowrap ${late ? TONE.declined : TONE[q.status]}`}>{q.shipmentId ? "Ачаа болсон" : late ? "Хугацаа дууссан" : QUOTE_LABEL[q.status]}</span>;
}

export function QuoteTable({ quotes, now, client = true }: { quotes: QuoteSummary[]; now: number; /** Say whose it is. */ client?: boolean }) {
  return (
    <table aria-label="Үнийн санал" className="w-full text-left text-sm max-md:block">
      <thead className="text-xs text-ink/70 max-md:sr-only">
        <tr>
          {["Санал", "Төлөв", "Нийт дүн", "Хүчинтэй", "Шинэчилсэн"].map((h) => (
            <th key={h} scope="col" className="px-3 py-2.5 font-medium whitespace-nowrap first:pl-5 last:pr-5">
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody className="divide-y divide-ink/10 border-t border-ink/10 max-md:block max-md:border-t-0">
        {quotes.map((q) => (
          <tr key={q.id} className="align-top max-md:grid max-md:grid-cols-[minmax(0,1fr)_auto] max-md:gap-x-3 max-md:gap-y-1.5 max-md:px-4 max-md:py-4">
            <th scope="row" className="px-3 py-3 font-normal first:pl-5 max-md:p-0 max-md:first:pl-0">
              <Link href={`/quotes/${q.id}`} className="text-[15px] font-semibold underline-offset-4 hover:text-brand hover:underline focus-visible:outline-2 focus-visible:outline-brand">
                {client ? q.clientName || "Харилцагчгүй" : q.number}
              </Link>
              <span className="tabular block text-[13px] text-ink/65">
                {client && `${q.number} · `}
                {q.products} бараа · {q.createdByName}
              </span>
            </th>
            <td className="px-3 py-3 max-md:p-0">
              <QuoteTag q={q} now={now} />
            </td>
            <td className="tabular px-3 py-3 font-semibold whitespace-nowrap max-md:p-0">{q.total > 0 ? mnt(q.total) : "–"}</td>
            <td className="px-3 py-3 whitespace-nowrap text-ink/70 max-md:p-0 max-md:text-right">
              {q.validUntil ? (
                <>
                  <span className="tabular">{shortDay(q.validUntil)}</span>
                  {q.status === "sent" && <span className="block text-[13px]">{dueText(q.validUntil, now)}</span>}
                </>
              ) : (
                <span className="max-md:hidden">–</span>
              )}
            </td>
            <td className="tabular px-3 py-3 whitespace-nowrap text-ink/65 last:pr-5 max-md:hidden">{when(q.updatedAt, now)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const is = (q: QuoteSummary, id: State | null, now: number) =>
  id === null || (id === "made" ? !!q.shipmentId : id === "expired" ? expired(q, now) : q.status === id && !(id === "sent" && expired(q, now)) && !(id === "accepted" && q.shipmentId));

export function QuoteBoard({ quotes, now }: { quotes: QuoteSummary[]; now: number }) {
  const [view, setView] = useState<State | null>(null);
  const [q, setQ] = useState("");
  const words = q.trim().toLowerCase();
  const found = quotes.filter((x) => !words || [x.number, x.clientName, x.createdByName].some((t) => t.toLowerCase().includes(words)));
  const shown = found.filter((x) => is(x, view, now));
  return (
    <>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <input value={q} onChange={(e) => setQ(e.target.value)} aria-label="Дугаар, харилцагчаар хайх" placeholder="Дугаар, харилцагч хайх" className="w-full rounded-full border border-ink/20 bg-paper px-4 py-2 text-sm placeholder:text-ink/65 focus:border-brand focus:outline-2 focus:outline-brand/25 sm:w-64" />
        <div role="radiogroup" aria-label="Төлөвөөр шүүх" className="flex flex-wrap gap-1">
          {VIEWS.map((v) => (
            <button key={v.label} type="button" role="radio" aria-checked={v.id === view} onClick={() => setView(v.id)} className={`rounded-full px-3.5 py-1.5 text-sm focus-visible:outline-2 focus-visible:outline-brand ${v.id === view ? "bg-brand/10 font-semibold text-brand-strong" : "text-ink/70 hover:bg-ink/5"}`}>
              {v.label} <span className="tabular">{found.filter((x) => is(x, v.id, now)).length}</span>
            </button>
          ))}
        </div>
      </div>
      <p role="status" className="sr-only">
        {shown.length} санал
      </p>
      <div className="overflow-hidden rounded-3xl border border-ink/10 bg-paper">
        {shown.length > 0 ? <QuoteTable quotes={shown} now={now} /> : <p className="px-5 py-8 text-sm text-ink/65">{quotes.length === 0 ? "Хадгалсан үнийн санал алга." : "Тохирох санал алга."}</p>}
      </div>
    </>
  );
}
