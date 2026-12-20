import { useState, type RefObject } from "react";
import { MAX_LINES } from "@/lib/api";
import { sampleLines } from "@/lib/samples";
import type { ParsedSheet } from "@/lib/spreadsheet";
import { AlertIcon, UploadIcon } from "../icons";
import { pill } from "./styles";

export type UploadInfo = { sheet: ParsedSheet; file: File; column: number; skipHeader: boolean; details: number[]; hsColumn: number | null };

/** Where the clerk gives the invoice: a file with its column choices, or pasted lines. */
export function UploadPanel({
  text,
  setText,
  upload,
  changeUpload,
  uploadError,
  failedFile,
  reading,
  notes,
  showPaste,
  setShowPaste,
  itemCount,
  tooMany,
  fileRef,
  handleFile,
  run,
  clearAll,
}: {
  text: string;
  setText: (text: string) => void;
  upload: UploadInfo | null;
  changeUpload: (patch: Partial<UploadInfo>) => void;
  uploadError: string | null;
  failedFile: File | null;
  reading: string | null;
  notes: string[];
  showPaste: boolean;
  setShowPaste: (show: boolean) => void;
  itemCount: number;
  tooMany: boolean;
  fileRef: RefObject<HTMLInputElement | null>;
  handleFile: (file: File | undefined) => void;
  run: () => void;
  clearAll: () => void;
}) {
  const [dragging, setDragging] = useState(false);

  return (
    <div className="flex flex-col gap-3 rounded-3xl bg-ink/[0.03] p-4 md:p-6">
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
        className={`flex flex-col items-center gap-2 rounded-2xl border-2 border-dashed px-4 text-center transition-colors ${
          upload ? "py-4" : "py-8"
        } ${dragging ? "border-brand bg-brand/[0.06]" : "border-ink/20 bg-paper"}`}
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
          <p className="text-[15px] font-semibold">
            {upload.sheet.fileName}
            <span className="ml-2 font-normal text-ink/65">· {itemCount} бараа</span>
          </p>
        ) : (
          <>
            <UploadIcon className="size-6 text-brand" />
            <p className="text-[16px] font-semibold">Нэхэмжлэхийн файлаа энд чирж оруулна уу (Excel, CSV, PDF, зураг)</p>
            <p className="text-sm text-ink/65">
              Үнэ, нийлүүлэгчийн мэдээллийг энэ браузерт нуугаад, үлдсэн бичвэрийг л AI-д илгээнэ.
            </p>
          </>
        )}
        <label
          htmlFor="invoice-file"
          className="mt-1 cursor-pointer rounded-full border border-ink/20 bg-paper px-4 py-2 text-sm font-semibold hover:bg-ink/5 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-brand"
        >
          {upload ? "Өөр файл сонгох" : "Файл сонгох"}
        </label>
      </div>

      {upload && upload.sheet.columns.length > 1 && (
        <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-paper px-4 py-2.5 text-sm text-ink/75">
          <label htmlFor="desc-col">Барааны нэр бичсэн багана:</label>
          <select
            id="desc-col"
            value={upload.column}
            onChange={(e) => changeUpload({ column: Number(e.target.value) })}
            className="max-w-[280px] truncate rounded-lg border border-ink/20 bg-paper px-2.5 py-1 text-sm font-semibold text-ink focus:border-brand focus:outline-2 focus:outline-brand/25"
          >
            {upload.sheet.columns.map((c) => (
              <option key={c.index} value={c.index}>
                {c.label}
                {c.sample ? ` (${c.sample.slice(0, 28)})` : ""}
              </option>
            ))}
          </select>
          <label className="inline-flex cursor-pointer items-center gap-1.5">
            <input
              type="checkbox"
              checked={upload.skipHeader}
              onChange={(e) => changeUpload({ skipHeader: e.target.checked })}
              className="accent-brand"
            />
            Эхний мөр нь баганын гарчиг
          </label>
          {upload.sheet.attributeColumns.filter((c) => c !== upload.column && c !== upload.hsColumn).length > 0 && (
            <div className="flex w-full flex-wrap items-center gap-x-3 gap-y-1.5">
              <span>Нэмж илгээх багана:</span>
              {upload.sheet.attributeColumns
                .filter((c) => c !== upload.column && c !== upload.hsColumn)
                .map((c) => (
                  <label key={c} className="inline-flex cursor-pointer items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={upload.details.includes(c)}
                      onChange={(e) =>
                        changeUpload({ details: e.target.checked ? [...upload.details, c] : upload.details.filter((d) => d !== c) })
                      }
                      className="accent-brand"
                    />
                    {upload.sheet.columns[c].label}
                  </label>
                ))}
              <span className="text-xs text-ink/55">Материал, найрлага зэрэг. Үнэ, нийлүүлэгчийн мэдээллийг хэзээ ч илгээхгүй.</span>
            </div>
          )}
          <div className="flex w-full flex-wrap items-center gap-3">
            <label htmlFor="hs-col">Нийлүүлэгчийн код бичсэн багана:</label>
            <select
              id="hs-col"
              value={upload.hsColumn ?? -1}
              onChange={(e) => changeUpload({ hsColumn: Number(e.target.value) < 0 ? null : Number(e.target.value) })}
              className="max-w-[280px] truncate rounded-lg border border-ink/20 bg-paper px-2.5 py-1 text-sm font-semibold text-ink focus:border-brand focus:outline-2 focus:outline-brand/25"
            >
              <option value={-1}>Байхгүй</option>
              {upload.sheet.columns
                .filter((c) => c.index !== upload.column)
                .map((c) => (
                  <option key={c.index} value={c.index}>
                    {c.label}
                    {c.sample ? ` (${c.sample.slice(0, 20)})` : ""}
                  </option>
                ))}
            </select>
            <span className="text-xs text-ink/55">AI-ийн кодтой таарвал «Бэлэн», зөрвөл «Шалгах» болно.</span>
          </div>
        </div>
      )}

      {reading && <p className="text-sm text-ink/65" aria-live="polite">{reading}</p>}
      {uploadError && (
        <p role="alert" className="flex items-start gap-2 text-sm text-warn">
          <AlertIcon className="mt-0.5 size-4 shrink-0" /> <span className="min-w-0 break-words">{uploadError}</span>
        </p>
      )}
      {failedFile && (
        <button
          type="button"
          onClick={() => handleFile(failedFile)}
          className="self-start rounded-full border border-ink/20 bg-paper px-4 py-2 text-sm font-semibold hover:bg-ink/5"
        >
          Дахин оролдох ({failedFile.name})
        </button>
      )}
      {!reading && notes.length > 0 && (
        <ul role="status" className="flex flex-col gap-1.5 text-sm text-ink/80">
          {notes.map((n) => (
            <li key={n} className="flex items-start gap-2">
              <AlertIcon className="mt-0.5 size-4 shrink-0 text-warn" /> <span className="min-w-0 break-words">{n}</span>
            </li>
          ))}
        </ul>
      )}

      {!upload && (showPaste || text) && (
        <>
          <label htmlFor="lines" className="text-sm text-ink/70">
            Мөр бүрд нэг барааны нэр, тайлбарыг бичнэ үү:
          </label>
          <textarea
            id="lines"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
                e.preventDefault();
                run();
              }
            }}
            rows={5}
            spellCheck={false}
            placeholder={"Men's cotton knit T-shirt\nПортланд цемент, 50 кг уут"}
            className="w-full resize-y rounded-2xl border border-ink/20 bg-paper px-4 py-3 text-[15px] leading-6 placeholder:text-ink/45 focus:border-brand focus:outline-2 focus:outline-brand/25"
          />
        </>
      )}

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
        {!text && !upload && (
          <>
            <button type="button" onClick={() => setShowPaste(true)} className="text-ink/75 underline-offset-4 hover:underline">
              Бичиж оруулах
            </button>
            <button
              type="button"
              onClick={() => {
                setShowPaste(true);
                setText(sampleLines());
              }}
              className="font-semibold text-brand underline-offset-4 hover:underline"
            >
              Жишээгээр турших
            </button>
          </>
        )}
        {(text || upload) && (
          <>
            <span className={`tabular ${tooMany ? "font-semibold text-warn" : "text-ink/70"}`}>
              {itemCount} бараа{tooMany && `. Нэг удаад ${MAX_LINES} хүртэл бараа оруулна`}
            </span>
            <button type="button" onClick={clearAll} className="text-ink/70 underline-offset-4 hover:underline">
              Цэвэрлэх
            </button>
          </>
        )}
        <button
          type="button"
          onClick={() => run()}
          disabled={itemCount === 0 || tooMany}
          className={`${pill} ml-auto bg-brand text-on-brand hover:bg-brand-strong`}
        >
          Код олох
        </button>
      </div>
    </div>
  );
}
