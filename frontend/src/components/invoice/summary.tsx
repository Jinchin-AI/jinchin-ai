import { useState, type ReactNode } from "react";
import { tally } from "@/lib/ask";
import type { Batch } from "@/lib/batch";
import { sumCosts, type RowCost } from "@/lib/cost";
import { formatCode, formatNatCode } from "@/lib/hs";
import { mnt } from "@/lib/money";
import { codeName, declQuantity, STATE_LABEL, type Row } from "@/lib/rows";
import type { TypedCode } from "@/lib/typed-code";
import { ArrowIcon, CheckIcon, ChevronIcon } from "../icons";
import { Border, CodePicker, NatPicker, Why } from "./row-parts";

/** What is done, then what is needed, one sentence each. */
function headline({ ready, mine, supplier, senior }: ReturnType<typeof tally>, left: number): string[] {
  if (left) return [`${left} барааны код хараахан гараагүй байна.`];
  if (!mine && !supplier && !senior) return ["Бүх барааны код бэлэн."];
  const need = mine ? `${mine} бараанд таны хариулт хэрэгтэй.` : supplier ? `${supplier} бараанд нийлүүлэгчийн хариу хэрэгтэй.` : `${senior} барааг ахлах хянана.`;
  return [...(ready ? [`${ready} барааны код бэлэн.`] : []), need];
}

function spent(seconds: number): string {
  return seconds < 90 ? `${Math.max(1, Math.round(seconds))} секундэд` : `${Math.round(seconds / 60)} минутад`;
}

function Action({ title, note, main, disabled, onClick }: { title: string; note: string; main?: boolean; disabled?: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={`flex min-h-36 flex-col justify-between gap-5 px-6 py-5 text-left transition-colors focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-ink disabled:opacity-50 ${
        main ? "bg-brand text-on-brand hover:bg-brand-strong" : "bg-wash text-on-wash hover:bg-brand hover:text-on-brand"
      }`}
    >
      <span className="flex w-full items-start justify-between gap-3 text-[22px] leading-tight font-semibold">
        {title} <ArrowIcon className="mt-1 size-5 shrink-0" />
      </span>
      <span className="text-[15px] leading-snug">{note}</span>
    </button>
  );
}

/** What the AI did, what it needs, and every product in one list. */
export function Summary({ rows, batch, seconds, costs, sent, busy, onAsk, onLetter, onReplyFrom, onExport, onReport, onTable, onNew, onNat, onCode, onTyped, onSenior, onQty, status }: {
  rows: Row[];
  batch: Batch;
  seconds: number | null;
  costs: RowCost[];
  /** The message to the supplier was copied. */
  sent: boolean;
  /** An Excel file is being made or saved. */
  busy: boolean;
  onAsk: (i: number | null) => void;
  onLetter: () => void;
  onReplyFrom: () => void;
  onExport: () => void;
  onReport: () => void;
  onTable: () => void;
  onNew: () => void;
  onNat: (i: number, code: string) => void;
  onCode: (i: number, hs6: string) => void;
  onTyped: (i: number, c: TypedCode) => void;
  onSenior: (i: number, to: boolean) => void;
  onQty: (i: number, v: string) => void;
  /** How the download went. */
  status: ReactNode;
}) {
  const [open, setOpen] = useState<number | null>(null);
  const t = tally(rows);
  const total = sumCosts(costs);
  const finished = t.mine === 0 && t.supplier === 0 && batch.complete;
  const convert = rows.filter((r) => declQuantity(r).needsInput).length;
  const auto = rows.filter((r) => r.auto).length;
  const link = "underline underline-offset-4 decoration-ink/30 hover:decoration-ink disabled:opacity-50";

  return (
    <div className="anim-fade-in flex flex-col gap-8">
      <div>
        <h1 className="text-[clamp(1.9rem,4.4vw,3.5rem)] leading-[1.12] font-semibold tracking-[-0.025em] text-balance">
          {headline(t, batch.left).map((s) => (
            <span key={s} className="block">
              {s}{" "}
            </span>
          ))}
        </h1>
        <p className="mt-4 max-w-[68ch] text-[17px] leading-relaxed text-ink/75">
          {finished && t.senior === 0
            ? "Мэдүүлэгт бичихийн өмнө доорх жагсаалтыг нэг хараад, Excel файлаа татна уу."
            : seconds !== null && `AI ${rows.length} барааны кодыг ${spent(seconds)} хайж, ${auto} барааг шууд бэлэн болгосон.`}
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {t.mine > 0 && <Action main title="Асуултад хариулах" note={`${t.mine} бараа. Мэдэхгүй зүйлээ нийлүүлэгчээс асууж болно.`} onClick={() => onAsk(null)} />}
        {t.supplier > 0 && !sent && (
          <Action main={t.mine === 0} title="Нийлүүлэгчээс асуух" note={`${t.supplier} асуултыг англи эсвэл хятад хэлээр бичиж өгнө.`} onClick={onLetter} />
        )}
        {t.supplier > 0 && (
          <Action main={t.mine === 0 && sent} title="Нийлүүлэгчийн хариу оруулах" note="Ирсэн имэйлийг хуулж тавихад AI уншаад кодыг шинэчилнэ." onClick={onReplyFrom} />
        )}
        <Action
          main={finished}
          disabled={!batch.complete || busy}
          title={busy ? "Бэлдэж байна…" : "Excel татах"}
          note={finished ? "Нэхэмжлэх дээр тань мэдүүлэг, үндэслэлийн хуудас нэмсэн файл." : "Хариулаагүй бараа «Шалгах» төлөвтэй гарна."}
          onClick={onExport}
        />
        {finished && <Action disabled={!batch.complete} title="Тайлан хэвлэх" note="Захиалагчид өгөх код, үндэслэл, татварын тайлан." onClick={onReport} />}
      </div>

      {status}

      <div>
        <div className="flex flex-wrap items-baseline justify-between gap-x-8 gap-y-2 border-b-2 border-ink pb-3">
          <h2 className="text-xl font-semibold">{batch.total} бараа</h2>
          {total.counted > 0 && (
            <p className="text-[15px] text-ink/75">
              Нийт татвар (ойролцоо): <span className="tabular text-xl font-semibold text-ink">{mnt(total.total)}</span>
              {total.missing > 0 && `, ${total.missing} бараа ороогүй`}
            </p>
          )}
        </div>
        {convert > 0 && <p className="border-b border-ink/15 py-3 text-[15px] text-warn">{convert} барааны тоо хэмжээг мэдүүлгийн нэгжээр оруулна уу.</p>}
        <ol>
          {rows.map((r, i) => {
            const c = costs[i];
            const tax = c?.state === "done" && c.cost.total != null ? mnt(c.cost.total) : "";
            const ask = r.state === "check";
            const shown = open === i;
            return (
              <li key={i} className="border-b border-ink/15">
                <div className="grid grid-cols-[1.75rem_minmax(0,1fr)] items-start gap-x-3 gap-y-1.5 py-4 lg:grid-cols-[1.75rem_minmax(0,1.15fr)_minmax(0,1fr)_8rem_11rem]">
                  <span className="tabular pt-0.5 text-sm text-ink/60">{i + 1}</span>
                  <p className="text-[17px] leading-snug break-words">{r.source}</p>
                  <div className="min-w-0 max-lg:col-start-2">
                    <p className={`tabular text-[19px] leading-snug font-semibold ${ask ? "text-ink/55" : ""}`}>{r.nat ? formatNatCode(r.nat) : formatCode(r.code)}</p>
                    <p className="line-clamp-2 text-sm text-ink/70" title={codeName(r)}>
                      {codeName(r)}
                    </p>
                    <Border r={r} i={i} onQty={(v) => onQty(i, v)} />
                  </div>
                  <p className="tabular pt-0.5 text-[15px] max-lg:col-start-2 lg:text-right">{tax && <><span className="text-ink/60 lg:hidden">Татвар </span>{tax}</>}</p>
                  <div className="flex items-center justify-between gap-2 max-lg:col-start-2 lg:justify-end">
                    {ask ? (
                      <button type="button" onClick={() => onAsk(i)} className="bg-amber px-4 py-2 text-[15px] font-semibold text-[#1c1400] hover:brightness-95">
                        {r.asked ? "Хариу хүлээнэ" : "Хариулах"}
                      </button>
                    ) : (
                      <span className={`inline-flex items-center gap-1.5 text-[15px] font-semibold ${r.state === "ready" ? "text-brand" : "text-ink/70"}`}>
                        {r.state === "ready" && <CheckIcon className="size-4" />} {STATE_LABEL[r.state]}
                      </span>
                    )}
                    <button
                      type="button"
                      aria-expanded={shown}
                      aria-label={`${i + 1}-р барааны дэлгэрэнгүй`}
                      title="Үндэслэл харах, код солих"
                      onClick={() => setOpen(shown ? null : i)}
                      className="p-2 text-ink/60 hover:text-ink"
                    >
                      <ChevronIcon className={`size-5 transition-transform ${shown ? "rotate-180" : ""}`} />
                    </button>
                  </div>
                </div>
                {shown && (
                  <div className="anim-expand mb-5 ml-10 flex max-w-[90ch] flex-col gap-4 border-l-2 border-ink/15 pl-5 text-[15px]">
                    <Why row={r} />
                    <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
                      <CodePicker r={r} i={i} onCode={(hs6) => onCode(i, hs6)} onTyped={(x) => onTyped(i, x)} />
                      <NatPicker r={r} i={i} onNat={(code) => onNat(i, code)} />
                      <button type="button" onClick={() => onSenior(i, r.state !== "senior")} className={link}>
                        {r.state === "senior" ? "Хянуулахаа болих" : "Ахлахаар хянуулах"}
                      </button>
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ol>
      </div>

      <div className="flex flex-wrap gap-x-8 gap-y-3 pb-6 text-[17px]">
        <button type="button" onClick={onTable} className={link}>
          Татвар тооцох, дэлгэрэнгүй хүснэгт
        </button>
        {!finished && (
          <button type="button" onClick={onReport} disabled={!batch.complete} className={link}>
            Тайлан хэвлэх
          </button>
        )}
        <button type="button" onClick={onNew} className={link}>
          Шинэ нэхэмжлэх
        </button>
      </div>
    </div>
  );
}
