"use client";

import { useRef, useState, type RefObject } from "react";
import { ApiError } from "@/lib/api";
import { FileError } from "@/lib/file-check";
import { kgText, netAboveGross, packLines, packTotals, qtyDiff, weightsOf, type PackLine, type Packing } from "@/lib/packing";
import type { Row } from "@/lib/rows";
import { extractItems, parseInvoiceFile } from "@/lib/spreadsheet";
import { AlertIcon, CheckIcon } from "../icons";
import { outline } from "./styles";

const ACCEPT = ".xlsx,.xls,.csv,.tsv,.txt,.pdf,image/*";
/** Longer invoices show the rows that disagree first; the rest open on request. */
const SHORT = 8;

/** "120" or "–". */
const n = (x: number | null | undefined) => (x == null ? "–" : kgText(x));
const qtyText = (qty: string | null | undefined, unit: string | null | undefined) => [qty, unit].filter(Boolean).join(" ") || "–";

type Verdict = { ok: boolean; text: string };

function verdict(r: Row): Verdict {
  if (r.pack === null) return { ok: false, text: "Жагсаалтад алга" };
  if (qtyDiff(r)) return { ok: false, text: "Тоо зөрсөн" };
  const w = weightsOf(r);
  if (netAboveGross(w)) return { ok: false, text: "Жин буруу" };
  if (w?.net == null || w?.gross == null) return { ok: false, text: "Жин алга" };
  return { ok: true, text: r.pack?.byOrder ? "Дарааллаар таарсан" : "Таарсан" };
}

function Chip({ v }: { v: Verdict }) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold whitespace-nowrap ${
        v.ok ? "bg-brand/10 text-brand-strong" : "bg-warn/10 text-warn"
      }`}
    >
      {v.ok ? <CheckIcon /> : <AlertIcon />}
      {v.text}
    </span>
  );
}

/**
 * The packing list against the invoice: weights and packages for the declaration, and where the two papers disagree.
 * `inputRef`: the file input, so other parts of the dashboard can open it.
 */
export function PackingPanel({ rows, packing, onPacking, onOpen, inputRef }: {
  rows: Row[];
  packing: Packing | null;
  onPacking: (read: { fileName: string; lines: PackLine[] } | null) => void;
  onOpen: (i: number) => void;
  inputRef: RefObject<HTMLInputElement | null>;
}) {
  const [reading, setReading] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const box = useRef<HTMLElement>(null);
  const weighed = rows.some((r) => weightsOf(r));
  const totals = packTotals(rows, packing?.extra);
  const verdicts = rows.map(verdict);
  const problems = verdicts.filter((v) => !v.ok).length + (packing?.extra.length ?? 0);

  async function read(file: File | undefined) {
    if (!file || reading) return;
    setError(null);
    setReading("Файлыг уншиж байна…");
    try {
      const sheet = await parseInvoiceFile(file, setReading);
      const lines = packLines(extractItems(sheet, sheet.defaultColumn, sheet.defaultSkipHeader, [], null));
      if (!lines.some((l) => l.net != null || l.gross != null || l.packages != null))
        throw new FileError("Энэ файлаас жин, хайрцгийн тоо олдсонгүй. Баглаа боодлын жагсаалт (packing list) мөн эсэхийг шалгана уу.");
      onPacking({ fileName: sheet.fileName, lines });
      setAll(false);
      requestAnimationFrame(() => box.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
    } catch (e) {
      setError(e instanceof FileError || e instanceof ApiError ? e.message : "Файлыг уншиж чадсангүй. Дахин оролдоно уу.");
    } finally {
      setReading(null);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  const input = (
    <input ref={inputRef} type="file" accept={ACCEPT} className="hidden" aria-label="Баглаа боодлын жагсаалт сонгох" onChange={(e) => read(e.target.files?.[0])} />
  );
  const choose = (label: string) => (
    <button type="button" onClick={() => inputRef.current?.click()} disabled={!!reading} className={outline}>
      {reading ? "Уншиж байна…" : label}
    </button>
  );
  const status = (reading || error) && (
    <p role={error ? "alert" : "status"} className={`text-[13px] ${error ? "text-warn" : "text-ink/70"}`}>
      {error ?? reading}
    </p>
  );
  const sums = (
    <p className="tabular text-[13px] text-ink/75">
      Нийт: <span className="font-semibold text-ink">{kgText(totals.packages)}</span> баглаа · бохир жин{" "}
      <span className="font-semibold text-ink">{kgText(totals.gross)} кг</span> · цэвэр жин{" "}
      <span className="font-semibold text-ink">{kgText(totals.net)} кг</span>
      {totals.missing > 0 && <span className="text-warn"> · {totals.missing} барааны жин алга</span>}
    </p>
  );

  if (!packing)
    return (
      <section ref={box} aria-label="Баримт тулгалт" className="scroll-mt-24 flex flex-col gap-3 rounded-2xl bg-paper p-5">
        {input}
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
          <div className="flex min-w-0 flex-1 basis-72 flex-col gap-1">
            <h3 className="text-sm font-bold">Баглаа боодлын жагсаалт</h3>
            <p className="text-[13px] text-ink/70">
              {weighed
                ? "Нэхэмжлэхэд жин бичсэн байна. Жагсаалтаа оруулбал хоёр баримтыг тулгаж, зөрүүг олно."
                : "Жагсаалтаа (packing list) оруулбал цэвэр, бохир жин, баглааны тоог мэдүүлэгт бөглөж, нэхэмжлэхтэй тулгана."}
            </p>
            <p className="text-xs text-ink/65">
              Excel, CSV файлыг зөвхөн энэ браузерт уншина. PDF, зурагны үнэ, нийлүүлэгчийн мэдээллийг нуугаад барааны мөрийг ялгахад л AI ашиглана.
            </p>
          </div>
          {choose("Жагсаалт оруулах")}
        </div>
        {weighed && sums}
        {status}
      </section>
    );

  const long = rows.length + packing.extra.length > SHORT;
  const shown = rows.map((r, i) => ({ r, i })).filter(({ i }) => all || !long || !verdicts[i].ok);
  const hidden = rows.length - shown.length;

  return (
    <section ref={box} aria-label="Баримт тулгалт" className="scroll-mt-24 flex flex-col gap-4 rounded-2xl bg-paper p-5">
      {input}
      <div className="flex flex-wrap items-start gap-x-6 gap-y-3">
        <div className="flex min-w-0 flex-1 basis-72 flex-col gap-1">
          <h3 className="text-sm font-bold">Нэхэмжлэх ба баглаа боодлын жагсаалт</h3>
          <p className="flex items-center gap-2 text-[15px]">
            {problems === 0 ? <CheckIcon className="size-4 text-brand" /> : <AlertIcon className="size-4 text-warn" />}
            {problems === 0 ? "Хоёр баримт таарч байна" : `${problems} зөрүү олдлоо`}
          </p>
          <p className="truncate text-xs text-ink/65">
            {packing.fileName}, {packing.lines} мөр
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {choose("Өөр жагсаалт")}
          <button type="button" onClick={() => onPacking(null)} disabled={!!reading} className={outline}>
            Хасах
          </button>
        </div>
      </div>
      {sums}
      {status}
      {/* Phones: one card per product, the verdict next to the name. */}
      <ul className="flex flex-col md:hidden">
        {shown.map(({ r, i }) => {
          const w = weightsOf(r);
          const diff = qtyDiff(r);
          const listed = r.pack?.names.join("; ");
          return (
            <li key={i} className="flex flex-col gap-1 border-t border-ink/10 py-3">
              <div className="flex items-start justify-between gap-3">
                <button type="button" onClick={() => onOpen(i)} className="min-w-0 text-left text-[14px] font-medium break-words">
                  <span className="tabular text-ink/65">{i + 1}.</span> {r.source}
                </button>
                <Chip v={verdicts[i]} />
              </div>
              {listed && listed !== r.source && <p className="text-xs break-words text-ink/65">Жагсаалтад: {listed}</p>}
              <p className="tabular text-xs text-ink/70">
                {qtyText(r.line?.qty, r.line?.unit)}
                {w && ` · ${n(w.packages)} баглаа · бохир ${n(w.gross)} кг · цэвэр ${n(w.net)} кг`}
              </p>
              {diff && (
                <p className="text-xs text-warn">
                  Жагсаалтад {kgText(diff.list)} {diff.unit ?? ""}
                </p>
              )}
            </li>
          );
        })}
        {packing.extra.map((l, k) => (
          <li key={`extra-${k}`} className="flex flex-col gap-1 border-t border-ink/10 py-3">
            <div className="flex items-start justify-between gap-3">
              <span className="min-w-0 text-[14px] font-medium break-words">{l.name}</span>
              <Chip v={{ ok: false, text: "Нэхэмжлэхэд алга" }} />
            </div>
            <p className="tabular text-xs text-ink/70">
              {qtyText(l.qty, l.unit)} · {n(l.packages)} баглаа · бохир {n(l.gross)} кг · цэвэр {n(l.net)} кг
            </p>
          </li>
        ))}
      </ul>
      <div className="-mx-1 hidden overflow-x-auto md:block">
        <table className="w-full min-w-[720px] text-left text-[13px]">
          <thead className="text-xs text-ink/65">
            <tr>
              {["#", "Нэхэмжлэх", "Жагсаалт", "Тоо хэмжээ", "Баглаа", "Бохир, кг", "Цэвэр, кг", ""].map((h, k) => (
                <th key={k} scope="col" className={`px-1 py-2 font-medium ${k >= 4 && k <= 6 ? "text-right" : ""}`}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="tabular">
            {shown.map(({ r, i }) => {
              const w = weightsOf(r);
              const diff = qtyDiff(r);
              return (
                <tr key={i} className="border-t border-ink/10 align-top">
                  <td className="px-1 py-2 text-ink/65">{i + 1}</td>
                  <td className="max-w-[220px] px-1 py-2">
                    <button type="button" onClick={() => onOpen(i)} className="text-left font-medium break-words hover:text-brand hover:underline">
                      {r.source}
                    </button>
                  </td>
                  <td className="max-w-[200px] px-1 py-2 break-words text-ink/70">{r.pack ? r.pack.names.join("; ") : "–"}</td>
                  <td className={`px-1 py-2 ${diff ? "text-warn" : ""}`}>
                    {qtyText(r.line?.qty, r.line?.unit)}
                    {diff && <span className="block text-xs">Жагсаалтад {kgText(diff.list)} {diff.unit ?? ""}</span>}
                  </td>
                  <td className="px-1 py-2 text-right">{n(w?.packages)}</td>
                  <td className="px-1 py-2 text-right">{n(w?.gross)}</td>
                  <td className={`px-1 py-2 text-right ${netAboveGross(w) ? "text-warn" : ""}`}>{n(w?.net)}</td>
                  <td className="px-1 py-2 text-right">
                    <Chip v={verdicts[i]} />
                  </td>
                </tr>
              );
            })}
            {packing.extra.map((l, k) => (
              <tr key={`extra-${k}`} className="border-t border-ink/10 bg-warn/[0.04] align-top">
                <td className="px-1 py-2 text-ink/65">–</td>
                <td className="px-1 py-2 text-ink/65">–</td>
                <td className="max-w-[200px] px-1 py-2 font-medium break-words">{l.name}</td>
                <td className="px-1 py-2">{qtyText(l.qty, l.unit)}</td>
                <td className="px-1 py-2 text-right">{n(l.packages)}</td>
                <td className="px-1 py-2 text-right">{n(l.gross)}</td>
                <td className="px-1 py-2 text-right">{n(l.net)}</td>
                <td className="px-1 py-2 text-right">
                  <Chip v={{ ok: false, text: "Нэхэмжлэхэд алга" }} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {long && (hidden > 0 || all) && (
        <button type="button" onClick={() => setAll((v) => !v)} className="self-start text-[13px] font-semibold text-brand underline-offset-4 hover:underline">
          {all ? "Зөрүүтэйг л харуулах" : `Таарсан ${hidden} барааг харах`}
        </button>
      )}
    </section>
  );
}
