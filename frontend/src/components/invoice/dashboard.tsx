"use client";

import type { ReactNode } from "react";
import type { CostSum, RowCost } from "@/lib/cost";
import { missingOf, originsOf, requirementsOf, taxByKind, taxByProduct, type ProductBar } from "@/lib/dashboard";
import { formatNatCode } from "@/lib/hs";
import { mnt } from "@/lib/money";
import type { Row } from "@/lib/rows";
import { outline } from "./styles";

/** Share as a whole percent, "<1%" below one. */
const pct = (x: number) => (x > 0 && x < 0.01 ? "<1%" : `${Math.round(x * 100)}%`);

function Panel({ title, note, children, className = "" }: { title: string; note?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section aria-label={title} className={`flex flex-col gap-4 rounded-2xl bg-paper p-5 ${className}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h3 className="text-sm font-bold">{title}</h3>
        {note && <p className="text-xs text-ink/60">{note}</p>}
      </div>
      {children}
    </section>
  );
}

/** A thin bar from the baseline, rounded at the data end. Width is the share of the largest. */
function Bar({ of, max, strong }: { of: number; max: number; strong?: boolean }) {
  const w = max > 0 ? Math.max(1.5, (of / max) * 100) : 0;
  return (
    <span className="relative block h-2.5 w-full" aria-hidden>
      <span className={`absolute inset-y-0 left-0 rounded-r-[4px] ${strong ? "bg-brand" : "bg-brand/55"}`} style={{ width: `${w}%` }} />
    </span>
  );
}

function Tile({ name, value, sub, green }: { name: string; value: string; sub?: string; green?: boolean }) {
  return (
    <div className="flex min-w-0 flex-col gap-1 rounded-2xl bg-paper px-5 py-4">
      <span className="text-xs text-ink/65">{name}</span>
      <span className={`tabular text-[26px] leading-tight font-bold tracking-[-0.4px] ${green ? "text-brand" : ""}`}>{value}</span>
      {sub && <span className="text-xs text-ink/60">{sub}</span>}
    </div>
  );
}

function ProductRow({ p, max, onOpen }: { p: ProductBar; max: number; onOpen: (i: number) => void }) {
  return (
    <li className="group relative">
      <button
        type="button"
        onClick={() => onOpen(p.index)}
        className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1.5 rounded-xl px-2 py-2 text-left hover:bg-ink/[0.03] focus-visible:outline-2 focus-visible:outline-brand"
        aria-label={`${p.name}: татвар ${mnt(p.tax)}, гаалийн үнийн ${pct(p.rate)}. Жагсаалтад нээх`}
      >
        <span className="min-w-0 truncate text-[13px] font-medium">
          {p.name} <span className="tabular font-normal text-ink/55">{formatNatCode(p.code)}</span>
        </span>
        <span className="tabular text-right text-[13px] font-semibold">{mnt(p.tax)}</span>
        <Bar of={p.tax} max={max} strong />
        <span className="tabular text-right text-xs text-ink/55">{pct(p.rate)}</span>
      </button>
      {/* Hover and focus detail: the parts of this product's tax. */}
      <div
        role="tooltip"
        className="pointer-events-none absolute top-full left-2 z-20 mt-1 hidden w-64 rounded-xl border border-ink/10 bg-paper p-3 text-xs shadow-lg group-focus-within:block group-hover:block"
      >
        <p className="mb-1.5 font-semibold">Гаалийн үнэ {mnt(p.value)}</p>
        <ul className="flex flex-col gap-1">
          {p.parts.map((t) => (
            <li key={t.kind} className="flex justify-between gap-3">
              <span className="text-ink/70">{t.name}</span>
              <span className="tabular">{mnt(t.amount)}</span>
            </li>
          ))}
        </ul>
      </div>
    </li>
  );
}

export function Dashboard({ rows, costs, total, onOpen, onCost }: {
  rows: Row[];
  costs: RowCost[];
  total: CostSum;
  /** Show this product in the list, opened. */
  onOpen: (index: number) => void;
  /** Open the tax settings (currency, rate, freight). */
  onCost: () => void;
}) {
  const kinds = taxByKind(total);
  const products = taxByProduct(rows, costs);
  const missing = missingOf(costs);
  const needs = requirementsOf(rows);
  const byOrigin = originsOf(costs);
  // Worth showing once at least one country is known.
  const origins = byOrigin.some((o) => o.origin) ? byOrigin : [];
  const deal = total.saves >= 1 ? total.saves : total.saved;
  const maxProduct = products.top[0]?.tax ?? 0;
  const maxKind = kinds[0]?.amount ?? 0;
  const maxOrigin = origins[0]?.value ?? 0;
  const counted = total.counted > 0;
  const gaps = [
    missing.value > 0 && `${missing.value} барааны үнэ эсвэл тоо хэмжээ дутуу`,
    missing.code > 0 && `${missing.code} бараанд 8 оронтой код сонгоогүй`,
    missing.rates > 0 && `${missing.rates} барааны татварын хувь gaali.mn-д алга`,
  ].filter(Boolean);

  return (
    <div className="flex flex-col gap-3 rounded-3xl bg-ink/[0.03] p-2">
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <Tile name="Нийт татвар (ойролцоо)" value={counted ? mnt(total.total) : "–"} sub={counted ? `Гаалийн үнийн ${pct(total.total / total.value)}` : undefined} />
        <Tile name="Гаалийн үнэ" value={counted ? mnt(total.value) : "–"} sub={counted ? `${total.counted} бараа` : undefined} />
        <Tile name="Импортын нийт өртөг" value={counted ? mnt(total.landed) : "–"} sub={counted ? "Гаалийн үнэ ба татвар" : undefined} />
        <Tile
          name={total.saves >= 1 ? "Гэрчилгээгээр хэмнэх" : "Гэрчилгээгээр хэмнэсэн"}
          value={deal >= 1 ? mnt(deal) : "–"}
          sub={deal >= 1 ? "Гарал үүслийн гэрчилгээ" : "Хөнгөлөлт хамаарахгүй"}
          green={deal >= 1}
        />
      </div>

      {(!counted || gaps.length > 0) && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl bg-paper px-5 py-3.5 text-sm">
          <p className="min-w-0 flex-1 basis-64 text-ink/75">
            {!counted ? "Татвар тооцохын тулд нэхэмжлэхийн валют, ханшийг оруулна уу." : `Тооцоонд ороогүй: ${gaps.join(", ")}.`}
          </p>
          <button type="button" onClick={onCost} className={outline}>
            Тооцоо нээх
          </button>
        </div>
      )}

      {counted && (
        <div className="grid gap-3 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
          <Panel title="Татвар бараагаар" note="Хувь: татвар ÷ гаалийн үнэ">
            <ol className="-mx-2 flex flex-col">
              {products.top.map((p) => (
                <ProductRow key={p.index} p={p} max={maxProduct} onOpen={onOpen} />
              ))}
            </ol>
            {products.rest.n > 0 && (
              <p className="text-xs text-ink/60">
                Бусад {products.rest.n} бараа: <span className="tabular font-semibold text-ink/80">{mnt(products.rest.tax)}</span>
              </p>
            )}
          </Panel>

          <div className="flex flex-col gap-3">
            <Panel title="Татварын бүрдэл">
              <ul className="flex flex-col gap-3">
                {kinds.map((k) => (
                  <li key={k.kind} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1.5">
                    <span className="truncate text-[13px] font-medium">{k.name}</span>
                    <span className="tabular text-right text-[13px] font-semibold">
                      {mnt(k.amount)} <span className="font-normal text-ink/55">{pct(k.share)}</span>
                    </span>
                    <span className="col-span-2">
                      <Bar of={k.amount} max={maxKind} />
                    </span>
                  </li>
                ))}
              </ul>
            </Panel>

            {origins.length > 0 && (
              <Panel title="Гарал үүсэл" note="Гаалийн үнээр">
                <ul className="flex flex-col gap-3">
                  {origins.map((o) => (
                    <li key={o.origin} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1.5">
                      <span className="truncate text-[13px] font-medium">
                        {o.name} <span className="font-normal text-ink/55">{o.n} бараа</span>
                      </span>
                      <span className="tabular text-right text-[13px] font-semibold">{pct(o.share)}</span>
                      <span className="col-span-2">
                        <Bar of={o.value} max={maxOrigin} />
                      </span>
                      {o.saves >= 1 && <span className="col-span-2 text-xs text-brand">Гэрчилгээтэй бол {mnt(o.saves)} хэмнэнэ</span>}
                    </li>
                  ))}
                </ul>
              </Panel>
            )}
          </div>
        </div>
      )}

      {needs.length > 0 && (
        <Panel title="Гаалийн шаардлага" note="Бараан дээр дарж жагсаалтад нээнэ">
          <ul className="grid gap-4 md:grid-cols-2">
            {needs.map((q) => (
              <li key={q.flag} className="flex flex-col gap-2">
                <p className="text-[13px]">
                  <span className="font-semibold">{q.label}</span> <span className="tabular text-ink/60">· {q.items.length} бараа</span>
                  <span className="block text-xs text-ink/60">{q.hint}</span>
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {q.items.map((x) => (
                    <button
                      key={x.index}
                      type="button"
                      onClick={() => onOpen(x.index)}
                      className="max-w-full truncate rounded-full border border-ink/15 px-2.5 py-1 text-xs hover:border-brand hover:text-brand focus-visible:outline-2 focus-visible:outline-brand"
                    >
                      {x.name}
                    </button>
                  ))}
                </div>
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </div>
  );
}
