import type { Batch } from "@/lib/batch";
import { AlertIcon, CheckIcon } from "../icons";
import { outline, pill } from "./styles";

export type ExcelMessage = { ok: boolean; text: string; /** An Excel file went out: the invoice is finished. */ file?: boolean };
export type HistoryState = { state: "idle" | "saving" } | { state: "saved"; /** Without a shipment. */ loose?: boolean } | { state: "error"; loose?: boolean; message: string; /** The codes are saved; only the shipment is not registered. */ shipment?: boolean };

/** Shown when classification stopped before every product had a code. */
export function IncompleteNotice({ batch, warning, onRetry }: { batch: Batch; warning?: string; onRetry: () => void }) {
  return (
    <div role="alert" className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-2xl bg-warn/[0.07] px-5 py-4 text-sm">
      <p className="min-w-0 flex-1 basis-64 text-warn">
        <span className="font-semibold">{batch.left} барааны код гараагүй.</span> {warning}
      </p>
      <button type="button" onClick={onRetry} className={`${pill} bg-brand text-on-brand hover:bg-brand-strong`}>
        Үргэлжлүүлэх
      </button>
    </div>
  );
}

/** How the Excel download and the history save went. Always in the page, so screen readers announce the messages when they appear. */
export function ExportStatus({
  excel,
  history,
  onRetry,
  onNew,
}: {
  excel: ExcelMessage | null;
  history: HistoryState;
  onRetry: () => void;
  onNew: () => void;
}) {
  const loose = history.state === "saved" && history.loose;
  const shown = excel || loose || history.state === "error";
  return (
    <div aria-live="polite" className={shown ? "flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl bg-brand/[0.07] px-5 py-3.5 text-sm" : "sr-only"}>
      <div className="flex min-w-0 flex-1 basis-64 flex-col gap-1">
        {excel && (
          <p className={`flex items-start gap-2 font-semibold ${excel.ok ? "text-brand" : "text-warn"}`}>
            {excel.ok ? <CheckIcon className="mt-0.5 size-4 shrink-0" /> : <AlertIcon className="mt-0.5 size-4 shrink-0" />}
            {excel.text}
          </p>
        )}
        {loose && (
          <p className="flex items-start gap-2 font-semibold text-brand">
            <CheckIcon className="mt-0.5 size-4 shrink-0" /> Түүхэнд хадгаллаа. Ачаа үүсээгүй.
          </p>
        )}
        {history.state === "error" && (
          <p className="break-words text-warn">
            {history.shipment ? "Код хадгалагдсан ч ачааг бүртгэж чадсангүй." : "Түүхэнд хадгалж чадсангүй."} {history.message}{" "}
            <button type="button" onClick={onRetry} className="font-semibold underline underline-offset-4">
              Дахин хадгалах
            </button>
          </p>
        )}
      </div>
      {excel?.file && (
        <button type="button" onClick={onNew} className={outline}>
          Шинэ нэхэмжлэх
        </button>
      )}
    </div>
  );
}
