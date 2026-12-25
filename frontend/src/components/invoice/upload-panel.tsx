import { useState, type RefObject } from "react";
import { MAX_LINES } from "@/lib/api";
import { sampleInvoice } from "@/lib/samples";
import type { ParsedSheet } from "@/lib/spreadsheet";
import { AlertIcon, ArrowIcon, CameraIcon, UploadIcon } from "../icons";
import { IdleRing } from "./idle-ring";
import { outline, pill } from "./styles";

export type UploadInfo = { sheet: ParsedSheet; file: File; column: number; skipHeader: boolean; details: number[]; hsColumn: number | null };

const select =
  "max-w-full truncate rounded-xl border border-ink/20 bg-paper px-3 py-2 text-sm font-semibold text-ink focus:border-brand focus:outline-2 focus:outline-brand/25";
const start = `${pill} cursor-pointer bg-brand px-8 py-3.5 text-base text-on-brand hover:bg-brand-strong @max-[420px]:px-5 @max-[420px]:py-2.5 @max-[420px]:text-sm`;

/** The start: drop a file, or type a product. A file that needs a look stops here with its one question. */
export function UploadPanel({ upload, changeUpload, uploadError, failedFile, reading, notes, itemCount, tooMany, fileRef, handleFile, onText, onRun, onClear, fill = false }: {
  upload: UploadInfo | null;
  changeUpload: (patch: Partial<UploadInfo>) => void;
  uploadError: string | null;
  failedFile: File | null;
  reading: string | null;
  notes: string[];
  itemCount: number;
  tooMany: boolean;
  fileRef: RefObject<HTMLInputElement | null>;
  handleFile: (file: File | undefined) => void;
  /** Typed or pasted products, one per line: starts at once. */
  onText: (text: string) => void;
  onRun: () => void;
  onClear: () => void;
  /** The start page on a laptop: fill the height left under the heading, the ring as large as fits. */
  fill?: boolean;
}) {
  const [dragging, setDragging] = useState(false);
  const [typed, setTyped] = useState("");

  return (
    <div className={fill ? "flex flex-col gap-5 lg:min-h-0 lg:flex-1 lg:gap-3" : "flex flex-col gap-5"}>
      {/* In fill mode this box is the height left for the ring; the ring is its shorter side. */}
      <div className={fill ? "lg:flex lg:min-h-0 lg:flex-1 lg:items-center lg:justify-center lg:[container-type:size]" : "contents"}>
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
        }}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          handleFile(e.dataTransfer.files?.[0]);
        }}
        className={
          upload
            ? `flex flex-col items-center justify-center gap-5 rounded-3xl border-2 border-dashed px-5 py-8 text-center transition-colors ${
                dragging ? "border-brand bg-brand/[0.06]" : "border-ink/20 bg-paper"
              }`
            // The whole ring fits under the heading on a laptop screen; below 400px the card would cover its dots.
            : `@container relative mx-auto w-[min(720px,100%,max(400px,calc(77svh_-_133px)))] ${fill ? "lg:w-[min(720px,100cqw,100cqh)]" : ""}`
        }
      >
        <input
          ref={fileRef}
          type="file"
          accept=".xlsx,.xls,.csv,.tsv,.txt,.pdf,.png,.jpg,.jpeg,.webp"
          className="peer sr-only"
          id="invoice-file"
          onChange={(e) => {
            handleFile(e.target.files?.[0]);
            e.target.value = ""; // so the same file can be chosen again after it is fixed
          }}
        />
        {upload ? (
          <Check upload={upload} changeUpload={changeUpload} notes={notes} itemCount={itemCount} tooMany={tooMany} onRun={onRun} onClear={onClear} />
        ) : (
          <>
            {/* The whole tariff, one dot per code; the invoice goes into its centre. */}
            <div className="relative mx-auto aspect-square w-full max-sm:w-[82%]">
              <IdleRing />
            </div>
            <div className="absolute top-1/2 left-1/2 w-[min(340px,56%)] -translate-x-1/2 @max-[420px]:w-[62%] -translate-y-1/2 max-sm:relative max-sm:top-auto max-sm:left-auto max-sm:mx-auto max-sm:-mt-24 max-sm:w-full max-sm:translate-x-0 max-sm:translate-y-0">
              <div
                className={`anim-rise flex flex-col items-center gap-3 rounded-[28px] bg-paper px-6 py-7 text-center @max-[560px]:gap-2 @max-[560px]:py-5 @max-[420px]:gap-1.5 @max-[420px]:rounded-[22px] @max-[420px]:px-4 @max-[420px]:py-4 shadow-[var(--shadow-lift)] transition-shadow ${dragging ? "ring-2 ring-brand" : ""}`}
                style={{ animationDelay: "160ms" }}
              >
                <span className="flex size-13 items-center justify-center rounded-full bg-brand/10 text-brand-strong @max-[560px]:size-10 @max-[420px]:hidden">
                  <UploadIcon className="size-6" />
                </span>
                <p className="text-[17px] font-semibold tracking-[-0.015em] text-balance @max-[560px]:text-base @max-[420px]:text-sm">Нэхэмжлэхээ энд оруулна уу</p>
                <div className="order-last mt-1 flex flex-wrap items-center justify-center gap-2">
                  <label htmlFor="invoice-file" className={`${start} peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-brand`}>
                    Файл сонгох
                  </label>
                  {/* Phones and tablets: straight to the camera, for a paper invoice. */}
                  <input
                    type="file"
                    accept="image/*"
                    capture="environment"
                    aria-label="Зураг авах"
                    className="peer/photo sr-only not-pointer-coarse:hidden"
                    id="invoice-photo"
                    onChange={(e) => {
                      handleFile(e.target.files?.[0]);
                      e.target.value = "";
                    }}
                  />
                  <label
                    htmlFor="invoice-photo"
                    className="hidden cursor-pointer items-center gap-2 rounded-full border border-ink/20 bg-paper px-6 py-3.5 text-sm font-semibold hover:bg-ink/5 pointer-coarse:inline-flex peer-focus-visible/photo:outline-2 peer-focus-visible/photo:outline-brand"
                  >
                    <CameraIcon className="size-5" />
                    Зураг авах
                  </label>
                </div>
                <p role="status" className="text-sm text-balance text-ink/65 @max-[420px]:text-xs">
                  {reading ?? "Excel, CSV, PDF эсвэл зураг"}
                </p>
              </div>
            </div>
          </>
        )}
      </div>
      </div>

      {uploadError && (
        <div role="alert" className="flex flex-wrap items-center justify-center gap-3 text-sm text-warn">
          <span className="min-w-0 break-words">{uploadError}</span>
          {failedFile && (
            <button type="button" onClick={() => handleFile(failedFile)} className={`${outline} text-ink`}>
              Дахин оролдох
            </button>
          )}
        </div>
      )}

      {!upload && (
        <>
          <p className="-mt-1 shrink-0 text-center text-[13px] text-ink/65">Цэг бүр нэг БТКУС код. Нийт 5,613.</p>
          {/* The other ways in share one row, so the start still fits one screen. */}
          <div className="flex shrink-0 flex-col items-center gap-x-5 gap-y-3 sm:flex-row sm:justify-center">
          <form
            className="relative w-full max-w-[460px]"
            onSubmit={(e) => {
              e.preventDefault();
              if (typed.trim() && !reading) onText(typed);
            }}
          >
            <input
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              onPaste={(e) => {
                // A copied list has one product per line. An input would join them into one.
                const list = e.clipboardData.getData("text");
                if (!/\S\s*\n\s*\S/.test(list)) return;
                e.preventDefault();
                onText(list);
              }}
              aria-label="Барааны нэр"
              placeholder="эсвэл барааны нэр бичнэ үү"
              className="w-full rounded-full border border-ink/20 bg-paper py-3.5 pr-14 pl-6 text-[15px] placeholder:text-ink/65 focus:border-brand focus:outline-2 focus:outline-brand/25"
            />
            {typed.trim() && (
              <button type="submit" aria-label="Код олох" className="absolute top-1/2 right-2 flex size-9 -translate-y-1/2 items-center justify-center rounded-full bg-brand text-on-brand hover:bg-brand-strong">
                <ArrowIcon />
              </button>
            )}
          </form>
          <button type="button" onClick={() => handleFile(sampleInvoice())} className="shrink-0 text-sm font-semibold text-brand underline-offset-4 hover:underline">
            Жишээ бараагаар туршиж үзэх
          </button>
          </div>
          <p className="flex shrink-0 items-center justify-center gap-2 text-sm text-ink/65">
            <svg viewBox="0 0 24 24" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>
              <rect x="5" y="11" width="14" height="9" rx="2.5" />
              <path d="M8 11V8a4 4 0 0 1 8 0v3" />
            </svg>
            Үнэ, нийлүүлэгчийн мэдээллийг AI хэзээ ч харахгүй
          </p>
        </>
      )}
    </div>
  );
}

/** A file that could not start by itself: what looks wrong, the column with the product names, and one button. */
function Check({ upload, changeUpload, notes, itemCount, tooMany, onRun, onClear }: {
  upload: UploadInfo;
  changeUpload: (patch: Partial<UploadInfo>) => void;
  notes: string[];
  itemCount: number;
  tooMany: boolean;
  onRun: () => void;
  onClear: () => void;
}) {
  const { columns, attributeColumns } = upload.sheet;
  const extra = attributeColumns.filter((c) => c !== upload.column && c !== upload.hsColumn);
  const all = [...notes, ...(tooMany ? [`Нэг удаад ${MAX_LINES} хүртэл бараа оруулна. Энэ файлд ${itemCount} бараа байна.`] : [])];
  return (
    <>
      <p className="max-w-full truncate text-lg font-bold">{upload.sheet.fileName}</p>
      {all.length > 0 && (
        <ul role="status" className="flex max-w-[60ch] flex-col gap-1.5 text-left text-sm text-ink/80">
          {all.map((n) => (
            <li key={n} className="flex items-start gap-2">
              <AlertIcon className="mt-0.5 size-4 shrink-0 text-warn" /> <span className="min-w-0 break-words">{n}</span>
            </li>
          ))}
        </ul>
      )}
      {columns.length > 1 && (
        <label className="flex max-w-full flex-col items-center gap-1.5 text-sm text-ink/75">
          Барааны нэр аль баганад байна?
          <select value={upload.column} onChange={(e) => changeUpload({ column: Number(e.target.value) })} className={select}>
            {columns.map((c) => (
              <option key={c.index} value={c.index}>
                {c.label}
                {c.sample ? ` (${c.sample.slice(0, 28)})` : ""}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="flex flex-wrap items-center justify-center gap-2">
        <button type="button" onClick={onClear} className={`${pill} text-ink/70 hover:bg-ink/5`}>
          Болих
        </button>
        <button type="button" onClick={onRun} disabled={itemCount === 0 || tooMany} className={start}>
          {itemCount} барааны код олох
        </button>
      </div>
      {columns.length > 1 && (
        <details className="max-w-full text-sm text-ink/70">
          <summary className="cursor-pointer">Нэмэлт тохиргоо</summary>
          <div className="mt-3 flex flex-col items-start gap-3 text-left">
            <label className="inline-flex cursor-pointer items-center gap-2">
              <input type="checkbox" checked={upload.skipHeader} onChange={(e) => changeUpload({ skipHeader: e.target.checked })} className="accent-brand" />
              Эхний мөр нь баганын гарчиг
            </label>
            <label className="flex max-w-full flex-wrap items-center gap-2">
              Нийлүүлэгчийн код:
              <select value={upload.hsColumn ?? -1} onChange={(e) => changeUpload({ hsColumn: Number(e.target.value) < 0 ? null : Number(e.target.value) })} className={select}>
                <option value={-1}>Байхгүй</option>
                {columns
                  .filter((c) => c.index !== upload.column)
                  .map((c) => (
                    <option key={c.index} value={c.index}>
                      {c.label}
                      {c.sample ? ` (${c.sample.slice(0, 20)})` : ""}
                    </option>
                  ))}
              </select>
            </label>
            {extra.length > 0 && (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                Нэмж илгээх багана:
                {extra.map((c) => (
                  <label key={c} className="inline-flex cursor-pointer items-center gap-2">
                    <input
                      type="checkbox"
                      checked={upload.details.includes(c)}
                      onChange={(e) => changeUpload({ details: e.target.checked ? [...upload.details, c] : upload.details.filter((d) => d !== c) })}
                      className="accent-brand"
                    />
                    {columns[c].label}
                  </label>
                ))}
              </div>
            )}
          </div>
        </details>
      )}
    </>
  );
}
