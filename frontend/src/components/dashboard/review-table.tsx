"use client";
// The senior's day in one table: every code handed up, the riskiest first, with why it came and what is not known.

import Link from "next/link";
import { useState } from "react";
import { fullCode, isNatOf } from "@/lib/hs";
import { byPriority, handedOn, RISK_LABEL, RISK_TONE, waitsForClient } from "@/lib/priority";
import { ESCALATE_REASON, MISSING_FACT } from "@/lib/review-reasons";
import type { ReviewItem } from "@/lib/server/review";
import { waited } from "@/lib/when";
import { quiet } from "./parts";

const FEW = 10;
const VIEWS = [
  { id: "all", label: "Бүгд", is: () => true },
  { id: "high", label: "Эрсдэл өндөр", is: (x: ReviewItem) => x.risk.level === "high" },
  { id: "facts", label: "Мэдээлэл дутуу", is: (x: ReviewItem) => (handedOn(x)?.missing.length ?? 0) > 0 },
  { id: "client", label: "Хариу хүлээж буй", is: waitsForClient },
];

export const RiskTag = ({ level }: { level: ReviewItem["risk"]["level"] }) => <span className={`inline-block rounded-full px-2.5 py-1 text-xs font-semibold whitespace-nowrap ${RISK_TONE[level]}`}>{RISK_LABEL[level]}</span>;

export function ReviewBoard({ items, now, early }: { items: ReviewItem[]; now: number; /** Codes a declarant has first. */ early: number }) {
  const [view, setView] = useState(VIEWS[0]);
  const list = items.filter(view.is).toSorted(byPriority);
  return (
    <section aria-label="Хянах бараа" className="flex min-w-0 flex-col gap-3 lg:col-span-2">
      <div role="radiogroup" aria-label="Барааг шүүх" className="grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-3">
        {VIEWS.map((v) => (
          <button key={v.id} type="button" role="radio" aria-checked={v === view} onClick={() => setView(v)} className={`flex flex-col justify-between gap-0.5 rounded-2xl border px-4 py-3 text-left focus-visible:outline-2 focus-visible:outline-brand ${v === view ? "border-brand bg-paper" : "border-transparent bg-ink/[0.03] hover:bg-ink/[0.06]"}`}>
            <span className="text-xs text-ink/70">{v.label}</span>
            <span className="tabular text-2xl font-bold">{items.filter(v.is).length}</span>
          </button>
        ))}
      </div>
      <div className="overflow-hidden rounded-3xl border border-ink/10 bg-paper">
        {list.length === 0 ? (
          <p className="px-5 py-8 text-sm text-ink/65">{items.length === 0 ? "Хянах бараа алга. Мэдүүлэгч шилжүүлсэн бараа энд ирнэ." : "Ийм бараа алга."}</p>
        ) : (
          <table aria-label="Хянах бараа, эрсдэлээр нь эрэмбэлсэн" className="w-full text-left text-sm max-md:block">
            <thead className="text-xs text-ink/70 max-md:sr-only">
              <tr>
                {["Бараа", "Илгээсэн код", "Шалтгаан, дутуу мэдээлэл", "Эрсдэл", "Хүлээсэн"].map((h) => (
                  <th key={h} scope="col" className="px-3 py-2.5 font-medium whitespace-nowrap first:pl-5">
                    {h}
                  </th>
                ))}
                <th scope="col" className="py-2.5 pr-5 pl-3">
                  <span className="sr-only">Үйлдэл</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ink/10 border-t border-ink/10 max-md:block max-md:border-t-0">
              {list.slice(0, FEW).map((x) => {
                const d = x.decision;
                const why = handedOn(x);
                return (
                  <tr key={d.id} className="align-top max-md:grid max-md:grid-cols-[minmax(0,1fr)_auto] max-md:gap-x-3 max-md:gap-y-1.5 max-md:px-4 max-md:py-4">
                    <th scope="row" className="px-3 py-3 font-normal first:pl-5 max-md:p-0 max-md:first:pl-0">
                      <Link href={`/queue?id=${d.id}`} className="text-[15px] font-semibold break-words underline-offset-4 hover:text-brand hover:underline focus-visible:outline-2 focus-visible:outline-brand">
                        {d.description}
                      </Link>
                      <span className="block text-[13px] text-ink/65">{[why?.by ?? d.created_by_name, x.ship?.shipName].filter(Boolean).join(" · ")}</span>
                    </th>
                    <td className="tabular px-3 py-3 whitespace-nowrap max-md:order-1 max-md:p-0">
                      {fullCode(d.chosen_code, d.nat_code)}
                      {!isNatOf(d.nat_code, d.chosen_code) && <span className="block text-[13px] text-ink/65">8 орон дутуу</span>}
                    </td>
                    <td className="px-3 py-3 max-md:order-1 max-md:col-span-2 max-md:p-0">
                      {why?.reason ? ESCALATE_REASON[why.reason] : why?.text ? <span className="line-clamp-2">{why.text}</span> : <span className="text-ink/65">Шалтгаан бичээгүй</span>}
                      {!!why?.missing.length && <span className="block text-[13px] text-ink/65">Дутуу: {why.missing.map((m) => MISSING_FACT[m]).join("; ")}</span>}
                      {waitsForClient(x) && <span className="block text-[13px] text-ink/65">Харилцагчийн хариу хүлээж байна</span>}
                    </td>
                    <td className="px-3 py-3 max-md:p-0">
                      <RiskTag level={x.risk.level} />
                    </td>
                    <td className="tabular px-3 py-3 whitespace-nowrap text-ink/65 max-md:order-1 max-md:p-0 max-md:text-[13px]">{waited(x.since, now)}</td>
                    <td className="py-2.5 pr-5 pl-3 text-right max-md:order-2 max-md:col-span-2 max-md:p-0 max-md:pt-1.5 max-md:text-left">
                      <Link href={`/queue?id=${d.id}`} aria-label={`Хянах: ${d.description}`} className={`${quiet} inline-block`}>
                        Хянах
                      </Link>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-ink/10 px-5 py-3 text-sm">
          {early > 0 && <span className="text-ink/65">Өөр {early} бараа эхлээд мэдүүлэгчээр шалгагдана.</span>}
          <Link href="/queue" className="ml-auto font-semibold text-brand underline-offset-4 hover:underline">
            Бүгдийг хянах{items.length > FEW && ` (${items.length})`}
          </Link>
        </div>
      </div>
    </section>
  );
}
