import type { Batch } from "@/lib/batch";
import { STATE_LABEL } from "@/lib/rows";
import { ArrowIcon, CopyIcon } from "../icons";
import { outline, pill } from "./styles";

export type Filter = "all" | "check" | "ready";
export type Progress = { done: number; total: number };

/** The bar above the table: filters, search, copy and download, and the progress while classifying. */
export function ResultsToolbar({
  source,
  progress,
  batch,
  rowCount,
  ready,
  check,
  senior,
  noNat,
  filter,
  setFilter,
  query,
  setQuery,
  copied,
  exporting,
  saving,
  questions,
  onAsk,
  onReplyFrom,
  onNext,
  onCopy,
  onExport,
  onReport,
  onStop,
  onNew,
}: {
  source: string;
  progress: Progress | null;
  batch: Batch;
  rowCount: number;
  ready: number;
  check: number;
  senior: number;
  /** Rows without an 8-digit code. */
  noNat: number;
  filter: Filter;
  setFilter: (filter: Filter) => void;
  query: string;
  setQuery: (query: string) => void;
  copied: boolean;
  exporting: boolean;
  saving: boolean;
  /** Lines only the supplier can clear up. */
  questions: number;
  /** Null once the supplier has every question. */
  onAsk: (() => void) | null;
  /** Set once the supplier was asked. */
  onReplyFrom: (() => void) | null;
  onNext: () => void;
  onCopy: () => void;
  onExport: () => void;
  onReport: () => void;
  onStop: () => void;
  onNew: () => void;
}) {
  const filters = [
    { id: "all", label: "Бүгд", n: rowCount },
    { id: "check", label: STATE_LABEL.check, n: check + senior },
    { id: "ready", label: STATE_LABEL.ready, n: ready },
  ] as const;

  return (
    <div className="sticky top-2 z-10 flex flex-wrap max-sm:static items-center gap-x-3 gap-y-2 rounded-2xl bg-paper/95 px-4 py-3 shadow-sm backdrop-blur">
      <div className="mr-1 min-w-0">
        <p className="truncate text-sm font-semibold">{source}</p>
        <p className="text-xs text-ink/60">
          {progress ? (
            `${progress.done} / ${progress.total} барааны код гарлаа`
          ) : (
            <>
              {batch.complete ? `${batch.total} бараа` : `${batch.total} бараанаас ${batch.done} барааны код гарсан`} ·{" "}
              <button type="button" onClick={onNew} className="font-semibold text-brand underline-offset-2 hover:underline">
                Шинэ нэхэмжлэх
              </button>
            </>
          )}
        </p>
      </div>

      <div role="radiogroup" aria-label="Төлөвөөр шүүх" className="flex flex-wrap gap-1">
        {filters.map((f) => (
          <button
            key={f.id}
            type="button"
            role="radio"
            aria-checked={filter === f.id}
            onClick={() => setFilter(f.id)}
            className={`rounded-full px-3 py-1.5 text-xs font-semibold transition-colors ${
              filter === f.id ? "bg-brand/10 text-brand" : "text-ink/65 hover:bg-ink/5"
            }`}
          >
            {f.label}{" "}
            <span key={f.n} className="tabular anim-tick">
              {f.n}
            </span>
          </button>
        ))}
      </div>

      {rowCount > 8 && (
        <>
          <label htmlFor="inv-search" className="sr-only">
            Бараа эсвэл код хайх
          </label>
          <input
            id="inv-search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Бараа эсвэл код хайх…"
            className="w-44 rounded-full border border-ink/20 bg-paper px-3.5 py-1.5 text-xs placeholder:text-ink/45 focus:border-brand focus:outline-2 focus:outline-brand/25"
          />
        </>
      )}

      <div className="ml-auto flex flex-wrap items-center gap-2 sm:justify-end">
        {progress ? (
          <button type="button" onClick={onStop} className={outline}>
            Зогсоох
          </button>
        ) : (
          <>
            {check > 0 && (
              <button type="button" onClick={onNext} className={`${outline} border-warn/40 text-warn hover:bg-warn/10`}>
                Дараагийнхыг шалгах <ArrowIcon className="size-3.5 rotate-90" />
              </button>
            )}
            {questions > 0 && onAsk && (
              <button type="button" onClick={onAsk} className={outline} title="Тодруулах асуултуудаар нийлүүлэгчид илгээх захидал бэлдэнэ">
                Нийлүүлэгчээс асуух <span className="tabular">{questions}</span>
              </button>
            )}
            {onReplyFrom && (
              <button type="button" onClick={onReplyFrom} className={`${outline} border-brand/40 text-brand hover:bg-brand/10`} title="Ирсэн имэйлийг хуулж тавихад AI уншаад кодыг шинэчилнэ">
                Нийлүүлэгчийн хариу оруулах
              </button>
            )}
            <button type="button" onClick={onCopy} disabled={!batch.complete} aria-describedby={batch.complete ? undefined : "batch-left"} className={outline} title={noNat > 0 ? `Бүх барааны 8 оронтой кодыг хуулна. ${noNat} бараанд код сонгоогүй тул мөр нь хоосон үлдэнэ.` : "Бүх барааны 8 оронтой кодыг хуулна"}>
              <CopyIcon className="size-3.5" />
              {copied ? (noNat > 0 ? `Хуулсан · ${noNat} дутуу` : "Хуулсан") : "Код хуулах"}
            </button>
            <button
              type="button"
              onClick={onReport}
              disabled={!batch.complete}
              aria-describedby={batch.complete ? undefined : "batch-left"}
              title="Код, үндэслэл, татварын тайланг хэвлэх эсвэл PDF-ээр хадгалах"
              className={outline}
            >
              Тайлан хэвлэх
            </button>
            <button
              type="button"
              onClick={onExport}
              disabled={exporting || saving || !batch.complete}
              aria-describedby={batch.complete ? undefined : "batch-left"}
              title="Таны нэхэмжлэх дээр «Мэдүүлэг», «Үндэслэл» хуудас нэмсэн Excel файл"
              className={`${pill} bg-brand py-2 text-on-brand hover:bg-brand-strong`}
            >
              {exporting ? "Бэлдэж байна…" : "Excel татах"}
            </button>
          </>
        )}
      </div>

      {progress && (
        <div
          className="h-1.5 w-full overflow-hidden rounded-full bg-ink/10"
          role="progressbar"
          aria-label="Код хайлтын явц"
          aria-valuemin={0}
          aria-valuemax={progress.total}
          aria-valuenow={progress.done}
        >
          <div
            className="h-full rounded-full bg-brand transition-[width] duration-700 ease-[cubic-bezier(0.2,0.8,0.2,1)]"
            style={{ width: `${Math.max(4, Math.round((progress.done / Math.max(progress.total, 1)) * 100))}%` }}
          />
        </div>
      )}
    </div>
  );
}
