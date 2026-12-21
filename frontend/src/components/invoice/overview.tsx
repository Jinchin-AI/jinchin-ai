import type { ReactNode } from "react";
import { FLAG_HINT, FLAG_LABEL, FLAGS } from "@/lib/border";
import type { CostSum } from "@/lib/cost";
import { mnt } from "@/lib/money";
import { codeFlags, declQuantity, type Row } from "@/lib/rows";

const took = (s: number) => (s < 90 ? `${Math.max(1, Math.round(s))} секундэд` : `${Math.round(s / 60)} минутад`);

/** The whole invoice in one line: codes, taxes, what a certificate saves, and what customs asks for. */
export function Overview({ rows, ready, seconds, total, costOpen, onCost, border, onBoard }: {
  rows: Row[];
  ready: number;
  /** How long the AI took; null when it did not finish. */
  seconds: number | null;
  total: CostSum;
  costOpen: boolean;
  onCost: () => void;
  /** Products ready to declare, from the border check. */
  border: { ready: number; total: number };
  /** Open the dashboard, where the border check is. */
  onBoard: () => void;
}) {
  const auto = rows.filter((r) => r.auto).length;
  const flags = FLAGS.map((f) => ({ f, n: rows.filter((r) => codeFlags(r.result, r.code, r.nat).includes(f)).length })).filter((x) => x.n > 0);
  const toConvert = rows.filter((r) => declQuantity(r).needsInput).length;
  const deal = total.saves >= 1 ? total.saves : total.saved;

  return (
    <div className="flex flex-col gap-2">
      <dl className="grid grid-cols-2 gap-x-6 gap-y-5 rounded-2xl bg-ink/[0.03] px-5 py-5 sm:flex sm:flex-wrap sm:gap-x-10 md:px-7">
        <Part name="Бэлэн код" value={`${ready} / ${rows.length}`}>
          {seconds !== null && auto > 0 && `AI ${took(seconds)} ${auto} кодыг шууд бэлэн болгосон`}
        </Part>
        <Part name="Мэдүүлэхэд бэлэн" value={`${border.ready} / ${border.total}`}>
          <button type="button" onClick={onBoard} className="font-semibold text-brand underline-offset-4 hover:underline">
            {border.ready === border.total ? "Шалгалтыг харах" : "Юу дутууг харах"}
          </button>
        </Part>
        <Part name="Нийт татвар (ойролцоо)" value={total.counted > 0 ? mnt(total.total) : "–"}>
          <button type="button" onClick={onCost} aria-expanded={costOpen} className="font-semibold text-brand underline-offset-4 hover:underline">
            {costOpen ? "Тооцоог хаах" : total.counted > 0 ? "Тооцоог харах" : "Татвар тооцох"}
          </button>
          {total.counted > 0 && total.missing > 0 && `, ${total.missing} бараа ороогүй`}
        </Part>
        {deal >= 1 && (
          <Part name={total.saves >= 1 ? "Хэмнэх боломж" : "Хэмнэсэн"} value={mnt(deal)} green>
            {total.saves >= 1 ? "Гарал үүслийн гэрчилгээтэй бол" : "Гарал үүслийн гэрчилгээгээр"}
          </Part>
        )}
        {flags.length > 0 && (
          <div className="min-w-0">
            <dt className="text-xs text-ink/65">Гаалийн шаардлага</dt>
            <dd className="mt-1.5 flex max-w-72 flex-wrap gap-1.5">
              {flags.map(({ f, n }) => (
                <span key={f} title={FLAG_HINT[f]} className="rounded-full bg-ink/[0.06] px-2.5 py-1 text-xs font-semibold text-ink/80">
                  {FLAG_LABEL[f]} <span className="tabular">{n}</span>
                </span>
              ))}
            </dd>
          </div>
        )}
      </dl>
      {toConvert > 0 && <p className="px-2 text-[13px] text-warn">{toConvert} барааны тоо хэмжээг мэдүүлгийн нэгжээр оруулна уу.</p>}
    </div>
  );
}

function Part({ name, value, green, children }: { name: string; value: string; green?: boolean; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-ink/65">{name}</dt>
      <dd>
        <span className={`tabular block text-lg leading-snug sm:text-[22px] font-bold ${green ? "text-brand" : ""}`}>{value}</span>
        <span className="block text-xs text-ink/65">{children}</span>
      </dd>
    </div>
  );
}
