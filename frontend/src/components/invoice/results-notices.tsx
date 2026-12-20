import type { Batch } from "@/lib/batch";
import { FLAG_HINT, FLAG_LABEL, FLAGS } from "@/lib/border";
import { codeFlags, declQuantity, type Row } from "@/lib/rows";
import { AlertIcon, CheckIcon } from "../icons";
import { outline, pill } from "./styles";

export type ExcelMessage = { ok: boolean; text: string };
export type HistoryState = { state: "idle" | "saving" | "saved" } | { state: "error"; message: string };

/** Shown when classification stopped before every product had a code. */
export function IncompleteNotice({ batch, warning, onRetry }: { batch: Batch; warning?: string; onRetry: () => void }) {
  return (
    <div id="batch-left" role="alert" className="flex flex-col items-start gap-2 rounded-2xl border border-warn/40 bg-warn/[0.06] px-4 py-3.5 text-sm">
      <p className="flex items-start gap-2 font-semibold text-warn">
        <AlertIcon className="mt-0.5 size-4 shrink-0" /> Зарим барааны код гараагүй байна.
      </p>
      <p>
        {batch.total} бараанаас {batch.done} барааны код гарсан. Үлдсэн {batch.left} барааны код гарсны дараа Excel татах боломжтой.
      </p>
      {warning && <p className="text-ink/65">Шалтгаан: {warning}</p>}
      <button type="button" onClick={onRetry} className={`${pill} mt-1 bg-brand py-2 text-on-brand hover:bg-brand-strong`}>
        Үлдсэн {batch.left} барааны кодыг олох
      </button>
    </div>
  );
}

/** What this run really took: nothing here is estimated. */
export function RunStats({ rows, seconds }: { rows: Row[]; seconds: number }) {
  const auto = rows.filter((r) => r.auto).length;
  const time = seconds < 90 ? `${Math.max(1, Math.round(seconds))} секундэд` : `${Math.round(seconds / 60)} минутад`;
  return (
    <p className="flex flex-wrap gap-x-2 px-2 text-sm">
      <span>
        <span className="tabular font-semibold">{rows.length}</span> барааны кодыг <span className="tabular font-semibold">{time}</span> гаргалаа:
      </span>
      <span className="font-semibold text-brand">
        <span className="tabular">{auto}</span> бараа шууд бэлэн{rows.length > auto && ","}
      </span>
      {rows.length > auto && (
        <span className="font-semibold text-warn">
          <span className="tabular">{rows.length - auto}</span> барааг шалгах хэрэгтэй
        </span>
      )}
    </p>
  );
}

/** How the Excel download and the history save went. Always in the page, so screen readers announce the messages when they appear. */
export function ExportStatus({ excel, history, onRetry }: { excel: ExcelMessage | null; history: HistoryState; onRetry: () => void }) {
  return (
    <div aria-live="polite" className={excel || history.state !== "idle" ? "flex flex-col items-start gap-1.5 rounded-2xl bg-paper px-4 py-3 text-sm" : "sr-only"}>
      {excel && (
        <p className={`flex items-start gap-2 ${excel.ok ? "" : "font-semibold text-warn"}`}>
          {excel.ok ? <CheckIcon className="mt-0.5 size-4 shrink-0 text-brand" /> : <AlertIcon className="mt-0.5 size-4 shrink-0" />}
          {excel.text}
        </p>
      )}
      {history.state === "saving" && <p className="pl-6 text-ink/65">Түүхэнд хадгалж байна…</p>}
      {history.state === "saved" && (
        <p className="flex items-start gap-2">
          <CheckIcon className="mt-0.5 size-4 shrink-0 text-brand" /> Түүхэнд хадгаллаа.
        </p>
      )}
      {history.state === "error" && (
        <>
          <p className="flex items-start gap-2 font-semibold text-warn">
            <AlertIcon className="mt-0.5 size-4 shrink-0" /> Түүхэнд хадгалж чадсангүй.
          </p>
          <p className="pl-6 break-words text-ink/65">Шалтгаан: {history.message}</p>
          <button type="button" onClick={onRetry} className={`${outline} ml-6`}>
            Дахин хадгалах
          </button>
        </>
      )}
    </div>
  );
}

/** What the border needs for these products, and how many quantities have to be converted. */
export function BorderSummary({ rows }: { rows: Row[] }) {
  const flagCount = FLAGS.map((f) => ({ f, n: rows.filter((r) => codeFlags(r.result, r.code, r.nat).includes(f)).length })).filter((x) => x.n > 0);
  const toConvert = rows.filter((r) => declQuantity(r).needsInput).length;
  if (flagCount.length === 0 && toConvert === 0) return null;
  return (
    <p className="flex flex-wrap gap-x-3 gap-y-1 px-2 text-xs text-ink/65">
      {flagCount.length > 0 && (
        <span>
          Гаалийн шаардлага:{" "}
          {flagCount.map(({ f, n }, k) => (
            <span key={f} title={FLAG_HINT[f]}>
              {k > 0 && " · "}
              <span className="tabular font-semibold text-ink/80">{n}</span> {FLAG_LABEL[f].toLowerCase()}
            </span>
          ))}
        </span>
      )}
      {toConvert > 0 && (
        <span>
          <span className="tabular font-semibold text-ink/80">{toConvert}</span> барааны тоо хэмжээг мэдүүлгийн нэгжээр оруулна уу
        </span>
      )}
    </p>
  );
}
