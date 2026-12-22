import type { ReactNode } from "react";
import { FLAG_HINT, FLAG_LABEL, FLAGS } from "@/lib/border";
import type { CostSum } from "@/lib/cost";
import { mnt } from "@/lib/money";
import { codeFlags, declQuantity, type Row } from "@/lib/rows";

export const took = (s: number) => (s < 90 ? `${Math.max(1, Math.round(s))} секундэд` : `${Math.round(s / 60)} минутад`);

const card = "flex min-w-0 flex-col gap-1 rounded-[22px] bg-paper px-6 py-5 shadow-[var(--shadow)] ring-1 ring-line";

/** The money and the papers, one card each: taxes, what a certificate saves, and what customs asks for. */
export function Overview({ rows, total, costOpen, onCost }: { rows: Row[]; total: CostSum; costOpen: boolean; onCost: () => void }) {
  const flags = FLAGS.map((f) => ({ f, n: rows.filter((r) => codeFlags(r.result, r.code, r.nat).includes(f)).length })).filter((x) => x.n > 0);
  const toConvert = rows.filter((r) => declQuantity(r).needsInput).length;
  const deal = total.saves >= 1 ? total.saves : total.saved;

  return (
    <div className="anim-rise flex flex-col gap-2" style={{ animationDelay: "180ms" }}>
      <div className="grid gap-3 sm:grid-cols-[repeat(auto-fit,minmax(250px,1fr))]">
        <Figure name="Нийт татвар (ойролцоо)" value={total.counted > 0 ? mnt(total.total) : "–"}>
          <button type="button" onClick={onCost} aria-expanded={costOpen} className="font-semibold text-brand underline-offset-4 hover:underline">
            {costOpen ? "Тооцоог хаах" : total.counted > 0 ? "Тооцоог харах" : "Татвар тооцох"}
          </button>
          {total.counted > 0 && total.missing > 0 && `, ${total.missing} бараа ороогүй`}
        </Figure>
        {deal >= 1 && (
          <Figure name={total.saves >= 1 ? "Хэмнэх боломж" : "Хэмнэсэн"} value={mnt(deal)} green>
            {total.saves >= 1 ? "Гарал үүслийн гэрчилгээтэй бол" : "Гарал үүслийн гэрчилгээгээр"}
          </Figure>
        )}
        {flags.length > 0 && (
          <div className={card}>
            <p className="text-sm text-ink/65">Гаалийн шаардлага</p>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {flags.map(({ f, n }) => (
                <span key={f} title={FLAG_HINT[f]} className="rounded-full bg-ink/[0.06] px-2.5 py-1 text-xs font-semibold text-ink/80">
                  {FLAG_LABEL[f]} <span className="tabular">{n}</span>
                </span>
              ))}
            </div>
          </div>
        )}
      </div>
      {toConvert > 0 && <p className="px-2 text-[13px] text-warn">{toConvert} барааны тоо хэмжээг мэдүүлгийн нэгжээр оруулна уу.</p>}
    </div>
  );
}

function Figure({ name, value, green, children }: { name: string; value: string; green?: boolean; children: ReactNode }) {
  return (
    <div className={card}>
      <p className="text-sm text-ink/65">{name}</p>
      <p className={`tabular text-[30px] leading-tight font-bold tracking-[-0.035em] ${green ? "text-brand" : ""}`}>{value}</p>
      <p className="text-[13px] text-ink/65">{children}</p>
    </div>
  );
}
