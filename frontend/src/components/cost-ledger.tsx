import type { ReactNode } from "react";
import { unitLabel } from "@/lib/border";
import { TAX_NAME, type Cost, type Tax } from "@/lib/cost";
import { mnt, percent } from "@/lib/money";
import { TARIFF_DATE } from "@/lib/tariff";

/** One line of the receipt: name, dots, amount. */
export function LedgerLine({ name, note, amount, strong }: { name: string; note?: ReactNode; amount: number | null; strong?: boolean }) {
  return (
    <div className={`flex items-baseline gap-2 ${strong ? "font-semibold" : "text-ink/80"}`}>
      <dt className="flex min-w-0 flex-1 items-baseline gap-2">
        <span className="min-w-0">
          {name}
          {note && <span className="tabular ml-1.5 text-xs font-normal text-ink/65">{note}</span>}
        </span>
        <span aria-hidden className="min-w-4 flex-1 border-b border-dotted border-ink/30" />
      </dt>
      <dd className="tabular shrink-0">{amount == null ? "…" : mnt(amount)}</dd>
    </div>
  );
}

function rateNote(t: Tax, qty: number | null, measure: string | null | undefined): string {
  if (!t.perUnit) return percent(t.rate);
  const unit = unitLabel(measure);
  const each = `${t.rate.toLocaleString("en-US")}₮`;
  return qty == null ? `${each}/${unit}` : `${each} × ${qty.toLocaleString("en-US")} ${unit}`;
}

/** What a certificate of origin saves, or would save. */
export function dealText(deal: NonNullable<Cost["deal"]>): string {
  return deal.applied
    ? `${deal.name}: гарал үүслийн гэрчилгээгээр гаалийн татвар ${percent(deal.rate)} болж, ${mnt(deal.saves)} хэмнэлээ.`
    : `${deal.name}: гарал үүслийн гэрчилгээтэй бол гаалийн татвар ${percent(deal.rate)} болж, ${mnt(deal.saves)} хэмнэнэ.`;
}

/** The taxes of one product, from its customs value to the total. */
export function CostLedger({ cost, qty, measure }: { cost: Cost; qty: number | null; measure: string | null | undefined }) {
  return (
    <div className="flex flex-col gap-2 text-sm">
      <dl className="flex flex-col gap-1.5">
        <LedgerLine name="Гаалийн үнэ" amount={cost.value} />
        {cost.taxes.map((t) => (
          <LedgerLine key={t.kind} name={TAX_NAME[t.kind]} note={rateNote(t, qty, measure)} amount={t.amount} />
        ))}
        <div className="mt-1 flex flex-col gap-1.5 border-t border-ink/15 pt-2">
          <LedgerLine name="Нийт татвар" amount={cost.total} strong />
          <LedgerLine name="Импортын нийт өртөг" amount={cost.landed} strong />
        </div>
      </dl>
      {cost.deal && <p className="text-[13px] text-brand">{dealText(cost.deal)}</p>}
      {cost.notes.map((n) => (
        <p key={n} className="text-[13px] text-warn">
          {n}
        </p>
      ))}
    </div>
  );
}

export function EstimateNote() {
  return (
    <p className="text-xs text-ink/65">
      Ойролцоо тооцоо. Татварын чөлөөлөлт, гаалийн хураамж ороогүй. Татварын хувь хэмжээ: gaali.mn, {TARIFF_DATE}. Мэдүүлэхийн өмнө gaali.mn дээр шалгана уу.
    </p>
  );
}
