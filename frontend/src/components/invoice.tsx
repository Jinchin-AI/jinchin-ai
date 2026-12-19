"use client";

import { useEffect, useRef, useState } from "react";
import { ApiError, canRetry, classifyChunked, codeInfo, errorText, MAX_LINES, untilAborted, type AgentStep, type Candidate, type ClassifyResult } from "@/lib/api";
import { codeLabel, reclassify } from "@/lib/clarify";
import { loadMemory, saveDecisions } from "@/lib/decisions";
import { toSave, type Unsaved } from "@/lib/export-history";
import { appendRows, batchOf, type Batch } from "@/lib/batch";
import { findMemory, type MemoryEntry } from "@/lib/memory";
import { aptaApplies, FLAG_HINT, FLAG_LABEL, unitBy, unitLabel } from "@/lib/border";
import { buildWorkbook, declQuantity, type Source } from "@/lib/declaration";
import { borderRival, checkReason, choices, codeFlags, confirmRow, natsFor, needsNat, newRow, pickCode, pickNat, READY_LABEL, STATE_LABEL, withCandidate, type Row, type RowState } from "@/lib/rows";
import { codePath, formatCode, formatNatCode, gaaliUrl, leafText } from "@/lib/hs";
import { sampleLines } from "@/lib/samples";
import { clip, FileError, MAX_DESCRIPTION, numberList } from "@/lib/file-check";
import { extractItems, parseInvoiceFile, sheetNotes, type LineInfo, type ParsedSheet } from "@/lib/spreadsheet";
import { AgentStages } from "./agent-stages";
import { Answering, ClarifyError, ClarifySteps, type ClarifyFailure } from "./clarify-steps";
import { AlertIcon, ArrowIcon, CheckIcon, ChevronIcon, CopyIcon, UploadIcon } from "./icons";

const CHUNK = 6; // backend/agent.py runs 6 rows in parallel per request
type Filter = "all" | "check" | "ready";
type State =
  | { status: "idle" }
  | { status: "loading"; done: number; total: number; rows: Row[] }
  | { status: "done"; total: number; rows: Row[]; warning?: string }
  | { status: "error"; message: string };

type UploadInfo = { sheet: ParsedSheet; file: File; column: number; skipHeader: boolean; details: number[]; hsColumn: number | null };

const pill =
  "rounded-full px-[22px] py-[11px] text-sm font-semibold transition-colors outline-offset-2 focus-visible:outline-2 focus-visible:outline-brand disabled:cursor-not-allowed disabled:opacity-50";

const TOOL_LABEL: Record<string, string> = {
  translate: "Орчуулга",
  search_btkus: "Хайлт",
  gaali_notes: "gaali.mn тайлбар",
  lookup_heading: "Зүйл шүүлт",
  re_search: "Дахин хайлт",
  gir_decide: "Шийдвэр",
};

function lines(text: string): string[] {
  return text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
}

/** Short code name a clerk can read: national leaf, then its heading ("Хөвөн · … цамц"). */
function codeName(r: Row): string {
  const cand = r.result.candidates.find((c) => c.hs6 === r.code);
  const path = (cand?.text_mn || cand?.text || r.result.code_text).split(" > ");
  const heading = (path[1] ?? "").replace(/\.$/, "");
  const leaf = natsFor(r.result, r.code).find((n) => n.code === r.nat)?.mn || path[path.length - 1];
  return heading && leaf.length < 40 ? `${leaf} · ${heading}` : leaf;
}

/** GIR 1 and 6 apply to nearly every item; only show the rule when it is a less common one. */
function notableRule(rule: string | null): string | null {
  return rule && /GIR\s*[2-5]/i.test(rule) ? rule : null;
}

function declCode(row: Row): string {
  return row.nat ? formatNatCode(row.nat) : formatCode(row.code);
}

function stepOf(raw: AgentStep): { tool?: string; summary: string } {
  return typeof raw === "string" ? { summary: raw } : raw;
}

function download(name: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function Invoice() {
  const [text, setText] = useState("");
  const [upload, setUpload] = useState<UploadInfo | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  /** The file whose reading failed on the server side, so the clerk can try again without choosing it again. */
  const [failedFile, setFailedFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  const [reading, setReading] = useState<string | null>(null);
  const [showPaste, setShowPaste] = useState(false);
  const [hints, setHints] = useState<(string | null)[]>([]);
  const [infos, setInfos] = useState<LineInfo[]>([]);
  const [state, setState] = useState<State>({ status: "idle" });
  const fileRef = useRef<HTMLInputElement>(null);
  /** The run in progress. Only that run may change the results; null when nothing is running. */
  const abortRef = useRef<AbortController | null>(null);
  /** The server refused the last request (HTTP 429); it is sent again at this time. */
  const [waitUntil, setWaitUntil] = useState<number | null>(null);

  const typed = lines(text);
  const items = typed.map(clip);
  const long = typed.flatMap((l, i) => (l.length > MAX_DESCRIPTION ? [i + 1] : []));
  const notes = [
    ...(upload ? sheetNotes(upload.sheet, upload.column, upload.skipHeader) : []),
    ...(long.length ? [`${long.length} барааны тайлбар хэт урт. Эхний ${MAX_DESCRIPTION} тэмдэгтийг л ашиглана. Барааны дугаар: ${numberList(long)}.`] : []),
  ];
  const tooMany = items.length > MAX_LINES;
  const rows = state.status === "done" || state.status === "loading" ? state.rows : [];
  const pending = rows.filter((r) => r.state === "check").length;
  // The count stored when classification started, not the number of rows that came back.
  const batch = batchOf("total" in state ? state.total : 0, rows.length);
  const step = rows.length === 0 ? 1 : pending > 0 ? 2 : batch.complete ? 3 : 1;

  async function handleFile(file: File | undefined) {
    if (!file || reading) return;
    setUploadError(null);
    setFailedFile(null);
    setReading("Файлыг уншиж байна…");
    try {
      const sheet = await parseInvoiceFile(file, setReading);
      const info = { sheet, file, column: sheet.defaultColumn, skipHeader: sheet.defaultSkipHeader, details: sheet.detailColumns, hsColumn: sheet.hsColumn };
      applyUpload(info);
    } catch (e) {
      if (e instanceof ApiError && canRetry(e)) setFailedFile(file);
      setUploadError(e instanceof FileError || e instanceof ApiError ? e.message : "Файлыг уншиж чадсангүй. Дахин оролдоно уу.");
    } finally {
      setReading(null);
    }
  }

  function applyUpload(info: UploadInfo) {
    const extracted = extractItems(info.sheet, info.column, info.skipHeader, info.details, info.hsColumn);
    setUpload(info);
    setText(extracted.map((x) => x.line).join("\n"));
    setHints(extracted.map((x) => x.hs));
    setInfos(extracted.map((x) => x.info));
    setState({ status: "idle" });
  }

  function changeUpload(patch: Partial<UploadInfo>) {
    if (!upload) return;
    const next = { ...upload, ...patch };
    next.details = next.details.filter((d) => d !== next.column && d !== next.hsColumn);
    applyUpload(next);
  }

  /** Classify every product, or with `retry` only the ones that are still missing. */
  async function run(retry = false) {
    if (items.length === 0 || tooMany || abortRef.current) return; // one run at a time
    const start = retry ? rows.length : 0;
    const todo = items.slice(start);
    const total = items.length;
    if (todo.length === 0) return;
    const controller = new AbortController();
    abortRef.current = controller;
    const { signal } = controller;
    const live = () => abortRef.current === controller;
    const onWait = (until: number | null) => {
      if (live()) setWaitUntil(until);
    };
    setState({ status: "loading", done: start, total, rows: retry ? rows : [] });
    const supplier = upload ? hints : [];
    const lineInfo = upload ? infos : [];
    // Codes the clerk approved before (empty without Supabase), and the supplier's codes so they can be picked.
    const infoOf = (codes: (string | null | undefined)[]) =>
      codeInfo([...new Set(codes.filter((s): s is string => !!s))], { signal, onWait })
        .then((list) => new Map(list.map((c) => [c.hs6, c])))
        .catch(() => new Map<string, Candidate>());
    const prepare = Promise.all([
      loadMemory()
        .catch(() => new Map<string, MemoryEntry>())
        .then(async (memory) => {
          const hits = items.map((source, i) => (i < start ? null : findMemory(source, memory)));
          return { hits, approved: await infoOf(hits.map((h) => h?.code)) };
        }),
      infoOf(supplier.slice(start)),
    ]);
    try {
      const [{ hits, approved }, extras] = await untilAborted(prepare, signal);
      // Append new rows only, so edits made while the rest is still streaming are kept.
      const merge = (prev: State, results: ClassifyResult[]): Row[] => {
        const kept = prev.status === "loading" || prev.status === "done" ? prev.rows : [];
        return appendRows(kept, results, start, (r, i) => {
          const source = items[i] ?? r.description;
          const supplierHs = supplier[i] ?? null;
          const memory = hits[i] ?? null;
          const result = withCandidate(
            withCandidate(r, supplierHs ? extras.get(supplierHs) : undefined),
            memory ? approved.get(memory.code) : undefined,
          );
          return newRow(result, { source, memory, supplierHs, line: lineInfo[i] ?? null });
        });
      };
      const results = await classifyChunked(todo, {
        k: 15,
        chunkSize: CHUNK,
        signal,
        onWait,
        onProgress: (done, _total, soFar) => {
          if (!live()) return;
          setState((prev) => ({ status: "loading", done: start + done, total, rows: merge(prev, soFar) }));
        },
      });
      if (!live()) return;
      setState((prev) => {
        const next = merge(prev, results);
        return next.length > 0 ? { status: "done", total, rows: next } : { status: "idle" };
      });
    } catch (e) {
      if (!live()) return; // a new invoice was started meanwhile
      if (e instanceof DOMException && e.name === "AbortError") {
        setState((prev) =>
          prev.status === "loading" && prev.rows.length > 0 ? { status: "done", total, rows: prev.rows } : { status: "idle" },
        );
        return;
      }
      const msg = errorText(e);
      setState((prev) =>
        prev.status === "loading" && prev.rows.length > 0
          ? { status: "done", total, rows: prev.rows, warning: msg }
          : { status: "error", message: msg },
      );
    } finally {
      if (live()) {
        abortRef.current = null;
        setWaitUntil(null);
      }
    }
  }

  function setRow(i: number, next: (r: Row) => Row) {
    setState((prev) =>
      prev.status === "done" || prev.status === "loading" ? { ...prev, rows: prev.rows.map((r, j) => (j === i ? next(r) : r)) } : prev,
    );
  }

  async function clarifyRow(i: number, answer: string) {
    if (state.status !== "done" && state.status !== "loading") return;
    const prevRow = state.rows[i];
    const steps = prevRow.clarified ?? [];
    const question = prevRow.result.clarifying_question ?? "";
    const next = await reclassify(prevRow.source, steps, question, answer);
    const known = (code: string | null | undefined) => prevRow.result.candidates.find((c) => c.hs6 === code);
    const same = (r: Row) =>
      r.result === prevRow.result && r.code === prevRow.code && r.nat === prevRow.nat && r.state === prevRow.state;
    // If the clerk changed this row (or opened another invoice) while waiting, their version stays.
    setRow(i, (r) => {
      if (!same(r)) return r;
      const row = newRow(withCandidate(withCandidate(next, known(prevRow.supplierHs)), known(prevRow.memory?.code)), {
        source: prevRow.source,
        memory: prevRow.memory,
        supplierHs: prevRow.supplierHs,
        clarified: true,
        line: prevRow.line,
      });
      const from = codeLabel(prevRow.result, prevRow.code, prevRow.nat);
      const to = codeLabel(row.result, row.code, row.nat);
      return { ...row, declQty: r.declQty, clarified: [...steps, { question, answer, from, to }] };
    });
  }

  function clearAll() {
    abortRef.current?.abort();
    abortRef.current = null;
    setWaitUntil(null);
    setText("");
    setUpload(null);
    setUploadError(null);
    setFailedFile(null);
    setHints([]);
    setInfos([]);
    setShowPaste(false);
    setState({ status: "idle" });
    if (fileRef.current) fileRef.current.value = "";
  }

  return (
    <div className="flex w-full max-w-[1040px] flex-col gap-5">
      <div className="flex flex-col gap-1.5 text-center">
        <h1 className="text-[30px] font-bold md:text-[32px]">Нэхэмжлэхийн БТКУС код</h1>
        <p className="mx-auto max-w-[640px] text-[15px] text-ink/70">
          Нэхэмжлэхээ оруулахад бараа тус бүрийн 8 оронтой БТКУС кодыг тодорхойлж өгнө.
        </p>
      </div>

      <ol aria-label="Алхмууд" className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        {["Нэхэмжлэхээ оруулна", "Анхаарах мөрүүдийг нягтална", "Excel татаж авна"].map((label, idx) => {
          const n = idx + 1;
          const current = n === step;
          const done = n < step;
          return (
            <li
              key={label}
              aria-current={current ? "step" : undefined}
              className={`flex items-center gap-2.5 rounded-2xl px-4 py-2.5 text-sm ${
                current ? "bg-brand/10 font-semibold text-brand" : done ? "bg-ink/[0.03] text-ink/70" : "bg-ink/[0.03] text-ink/50"
              }`}
            >
              <span
                className={`flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                  current ? "bg-brand text-on-brand" : done ? "bg-brand/15 text-brand" : "bg-ink/10 text-ink/60"
                }`}
              >
                {done ? <CheckIcon className="size-3.5" /> : n}
              </span>
              {label}
            </li>
          );
        })}
      </ol>

      {state.status === "done" || state.status === "loading" ? null : (
        <div className="flex flex-col gap-3 rounded-3xl bg-ink/[0.03] p-4 md:p-6">
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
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
              className="sr-only"
              id="invoice-file"
              onChange={(e) => {
                handleFile(e.target.files?.[0]);
                e.target.value = ""; // so the same file can be chosen again after it is fixed
              }}
            />
            {upload ? (
              <p className="text-[15px] font-semibold">
                {upload.sheet.fileName}
                <span className="ml-2 font-normal text-ink/65">· {items.length} бараа</span>
              </p>
            ) : (
              <>
                <UploadIcon className="size-6 text-brand" />
                <p className="text-[16px] font-semibold">Нэхэмжлэхээ энд чирж оруулна уу (Excel, CSV, PDF, зураг)</p>
                <p className="text-sm text-ink/65">
                  Үнэ болон нийлүүлэгчийн мэдээлэл гадагш илгээгдэхгүй, зөвхөн барааны нэр, тайлбарыг уншина.
                </p>
              </>
            )}
            <label
              htmlFor="invoice-file"
              className="mt-1 cursor-pointer rounded-full border border-ink/20 bg-paper px-4 py-2 text-sm font-semibold hover:bg-ink/5"
            >
              {upload ? "Өөр файл" : "Файл сонгох"}
            </label>
          </div>

          {upload && upload.sheet.columns.length > 1 && (
            <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-paper px-4 py-2.5 text-sm text-ink/75">
              <label htmlFor="desc-col">Тайлбарын багана:</label>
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
                Эхний мөр гарчиг
              </label>
              {upload.sheet.attributeColumns.filter((c) => c !== upload.column && c !== upload.hsColumn).length > 0 && (
                <div className="flex w-full flex-wrap items-center gap-x-3 gap-y-1.5">
                  <span>Хамт илгээх мэдээлэл:</span>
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
                  <span className="text-xs text-ink/55">материал, найрлага зэрэг. Үнэ, нийлүүлэгч хэзээ ч илгээгдэхгүй.</span>
                </div>
              )}
              <div className="flex w-full flex-wrap items-center gap-3">
                <label htmlFor="hs-col">Нийлүүлэгчийн бичсэн код:</label>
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
                <span className="text-xs text-ink/55">Таарвал «Бэлэн», зөрвөл сонголтод гарна.</span>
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
                Барааны нэр, тайлбарыг мөр бүрээр нь оруулна уу:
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
                  Жишээ оруулах
                </button>
              </>
            )}
            {(text || upload) && (
              <>
                <span className={`tabular ${tooMany ? "font-semibold text-warn" : "text-ink/70"}`}>
                  {items.length} бараа{tooMany && ` — нэг удаад ${MAX_LINES} хүртэл`}
                </span>
                <button type="button" onClick={clearAll} className="text-ink/70 underline-offset-4 hover:underline">
                  Цэвэрлэх
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => run()}
              disabled={items.length === 0 || tooMany}
              className={`${pill} ml-auto bg-brand text-on-brand hover:bg-brand-strong`}
            >
              Код олох
            </button>
          </div>
        </div>
      )}

      <div aria-live="polite" className="contents">

        {state.status === "error" && (
          <div role="alert" className="flex items-center gap-2 rounded-3xl bg-warn/[0.06] p-6 text-[15px]">
            <AlertIcon className="size-4 text-warn" />
            <span className="font-semibold text-warn">Код олж чадсангүй.</span> {state.message}
          </div>
        )}

      </div>

      {(state.status === "loading" || state.status === "done") && (
        <Results
          rows={state.rows}
          pending={items.slice(state.rows.length)}
          batch={batch}
          progress={state.status === "loading" ? { done: state.done, total: state.total } : null}
          waitUntil={waitUntil}
          source={upload ? upload.sheet.fileName : "Хуулж тавьсан жагсаалт"}
          sourceData={
            upload
              ? { fileName: upload.sheet.fileName, file: upload.file, rows: [...upload.sheet.before, ...upload.sheet.rows], sheetName: upload.sheet.sheetName }
              : { fileName: "nekhemjlekh", file: null, rows: [["Барааны тайлбар"], ...items.map((l) => [l])] }
          }
          warning={state.status === "done" ? state.warning : undefined}
          setRow={setRow}
          onClarify={clarifyRow}
          onRetry={() => run(true)}
          onStop={() => abortRef.current?.abort()}
          onNew={clearAll}
        />
      )}
    </div>
  );
}

/** Digits roll in on short reels, left to right, like a departure board. */
function CodeReveal({ code }: { code: string }) {
  return (
    <p className="tabular text-[19px] leading-[1.2] font-bold" aria-label={code}>
      {[...code].map((ch, k) => {
        const delay = { animationDelay: `${60 + k * 55}ms` };
        if (!/\d/.test(ch))
          return (
            <span key={k} className="anim-fade-in" style={delay} aria-hidden>
              {ch}
            </span>
          );
        const t = Number(ch);
        return (
          <span key={k} className="flap" aria-hidden>
            <span className="flap-reel" style={delay}>
              {Array.from({ length: 7 }, (_, j) => (
                <span key={j}>{(t + 4 + j) % 10}</span>
              ))}
            </span>
          </span>
        );
      })}
    </p>
  );
}

function StatusChip({ state, stamp }: { state: RowState | "pending"; stamp?: boolean }) {
  const s = stamp ? "anim-stamp " : "";
  if (state === "pending")
    return (
      <span className="inline-flex items-center gap-1.5 text-xs text-ink/55">
        <span className="size-1.5 animate-pulse rounded-full bg-brand" aria-hidden />
        Шалгаж байна…
      </span>
    );
  if (state === "ready")
    return (
      <span className={`${s}inline-flex items-center gap-1 rounded-full bg-brand/10 px-2.5 py-1 text-xs font-semibold text-brand`}>
        <CheckIcon className="size-3.5" /> {STATE_LABEL.ready}
      </span>
    );
  if (state === "check")
    return (
      <span className={`${s}inline-flex items-center gap-1 rounded-full bg-warn/10 px-2.5 py-1 text-xs font-semibold text-warn`}>
        <AlertIcon className="size-3.5" /> {STATE_LABEL.check}
      </span>
    );
  return <span className="inline-flex rounded-full bg-ink/[0.06] px-2.5 py-1 text-xs font-semibold text-ink/70">Ахлахад</span>;
}

/** Shown while the server's request limit (HTTP 429) is being waited out. */
function BusyNotice({ until }: { until: number }) {
  const [left, setLeft] = useState<number | null>(null);
  useEffect(() => {
    const tick = () => setLeft(Math.max(0, Math.ceil((until - Date.now()) / 1000)));
    const first = setTimeout(tick);
    const timer = setInterval(tick, 1000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [until]);
  return (
    <div className="flex items-start gap-2 rounded-2xl border border-ink/15 bg-paper px-4 py-3 text-sm">
      <AlertIcon className="mt-0.5 size-4 shrink-0 text-warn" />
      <p>
        <span role="status">Хэт олон хүсэлт илгээсэн тул түр хүлээж байна. Ангилал автоматаар үргэлжилнэ.</span>{" "}
        {left !== null && (
          <span className="tabular font-semibold" aria-hidden>
            {left} сек
          </span>
        )}
      </p>
    </div>
  );
}

const outline =
  "inline-flex items-center gap-1.5 rounded-full border border-ink/20 bg-paper px-3.5 py-1.5 text-sm font-semibold hover:bg-ink/5 disabled:opacity-50";
const replyChip =
  "rounded-full border border-brand/40 bg-paper px-3.5 py-1.5 text-sm font-semibold text-brand hover:bg-brand hover:text-on-brand disabled:opacity-50";

const replyChosen = "rounded-full border border-brand bg-brand px-3.5 py-1.5 text-sm font-semibold text-on-brand hover:bg-brand-strong disabled:opacity-80";

function Results({
  rows,
  pending,
  progress,
  waitUntil,
  source,
  sourceData,
  batch,
  warning,
  setRow,
  onClarify,
  onRetry,
  onStop,
  onNew,
}: {
  rows: Row[];
  pending: string[];
  progress: { done: number; total: number } | null;
  waitUntil: number | null;
  source: string;
  sourceData: Source;
  batch: Batch;
  warning?: string;
  setRow: (i: number, next: (r: Row) => Row) => void;
  onClarify: (i: number, answer: string) => Promise<void>;
  onRetry: () => void;
  onStop: () => void;
  onNew: () => void;
}) {
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<Record<number, boolean>>({});
  const [answer, setAnswer] = useState<Record<number, string>>({});
  const [busy, setBusy] = useState<{ index: number; answer: string } | null>(null);
  const [rowError, setRowError] = useState<Record<number, ClarifyFailure | null>>({});
  const [copied, setCopied] = useState(false);
  const [saved, setSaved] = useState<Record<number, string>>({});
  /** The Excel download and the history save succeed or fail separately, so each has its own message. */
  const [excel, setExcel] = useState<{ ok: boolean; text: string } | null>(null);
  const [history, setHistory] = useState<{ state: "idle" | "saving" | "saved" } | { state: "error"; message: string }>({ state: "idle" });
  /** Rows of the last download that are not in the history yet, with their record ids. */
  const [unsaved, setUnsaved] = useState<Unsaved[]>([]);
  /** True while a download or save runs: a ref, because a second click can come before the buttons update. */
  const lock = useRef(false);
  /** True while an answer is processed, for the same reason. */
  const replying = useRef(false);
  const [jump, setJump] = useState(-1);
  const [exporting, setExporting] = useState(false);

  const ready = rows.filter((r) => r.state === "ready").length;
  const check = rows.filter((r) => r.state === "check").length;
  const senior = rows.filter((r) => r.state === "senior").length;
  const flagCount = (["licence", "barcode", "lab", "excise"] as const)
    .map((f) => ({ f, n: rows.filter((r) => codeFlags(r.result, r.code, r.nat).includes(f)).length }))
    .filter((x) => x.n > 0);
  const noNat = rows.filter((r) => !r.nat).length;
  const toConvert = rows.filter((r) => declQuantity(r).needsInput).length;

  const needle = query.trim().toLowerCase();
  const shown = rows
    .map((row, index) => ({ row, index }))
    .filter(
      ({ row }) =>
        (filter === "all" || (filter === "check" ? row.state !== "ready" : row.state === "ready")) &&
        (!needle || row.result.description.toLowerCase().includes(needle) || (row.nat ?? row.code).startsWith(needle.replaceAll(".", ""))),
    );

  async function reply(i: number, text: string) {
    const a = text.trim();
    if (!a || replying.current) return;
    replying.current = true;
    setBusy({ index: i, answer: a });
    setRowError((prev) => ({ ...prev, [i]: null }));
    try {
      await onClarify(i, a);
      setAnswer((prev) => ({ ...prev, [i]: "" }));
    } catch (e) {
      setRowError((prev) => ({ ...prev, [i]: { answer: a, message: errorText(e), canRetry: canRetry(e) } }));
    } finally {
      replying.current = false;
      setBusy(null);
    }
  }

  function nextCheck() {
    const idx = rows.map((r, i) => (r.state === "check" ? i : -1)).filter((i) => i >= 0);
    if (idx.length === 0) return;
    const target = idx.find((i) => i > jump) ?? idx[0];
    setJump(target);
    if (filter === "ready") setFilter("all");
    requestAnimationFrame(() => {
      document.getElementById(`row-${target}`)?.scrollIntoView({ block: "center", behavior: "smooth" });
      document.getElementById(`work-${target}`)?.querySelector<HTMLElement>("button, input, select")?.focus({ preventScroll: true });
    });
  }

  async function exportExcel() {
    if (!batch.complete || lock.current) return;
    lock.current = true;
    await downloadAndSave();
    lock.current = false;
  }

  async function retrySave() {
    if (lock.current) return;
    lock.current = true;
    await saveHistory(unsaved);
    lock.current = false;
  }

  async function downloadAndSave() {
    setExporting(true);
    setExcel(null);
    try {
      const { blob, fileName, keptOriginal } = await buildWorkbook(sourceData, rows);
      download(fileName, blob);
      const copied = /\.xlsx$/i.test(sourceData.file?.name ?? "") && !keptOriginal ? " Эх файлыг хуулж чадсангүй, нэхэмжлэхийг шинэ хуудсанд хууллаа." : "";
      setExcel({ ok: true, text: `Excel файл амжилттай татагдлаа.${copied}` });
    } catch {
      setExcel({ ok: false, text: "Excel файл үүсгэж чадсангүй." });
      return;
    } finally {
      setExporting(false);
    }
    await saveHistory(toSave(rows, saved, unsaved));
  }

  /** Keep a history of what the clerk exported. After an error the same rows, with the same ids, are sent again. */
  async function saveHistory(list: Unsaved[]) {
    setUnsaved(list);
    if (list.length === 0) {
      setHistory((prev) => (prev.state === "error" ? { state: "idle" } : prev));
      return;
    }
    setHistory({ state: "saving" });
    try {
      await saveDecisions(list.map((u) => u.decision));
      setSaved((prev) => ({ ...prev, ...Object.fromEntries(list.map((u) => [u.index, u.sig])) }));
      setUnsaved([]);
      setHistory({ state: "saved" });
    } catch (e) {
      setHistory({ state: "error", message: e instanceof Error ? e.message : String(e) });
    }
  }

  async function copyCodes() {
    try {
      await navigator.clipboard.writeText(rows.map((r) => r.nat ?? "").join("\n"));
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {}
  }

  const filters = [
    { id: "all", label: "Бүгд", n: rows.length },
    { id: "check", label: STATE_LABEL.check, n: check + senior },
    { id: "ready", label: STATE_LABEL.ready, n: ready },
  ] as const;

  return (
    <section aria-label="Үр дүн" className="flex flex-col gap-3 rounded-3xl bg-ink/[0.03] p-3 md:p-4">
      <div className="sticky top-2 z-10 flex flex-wrap max-sm:static items-center gap-x-3 gap-y-2 rounded-2xl bg-paper/95 px-4 py-3 shadow-sm backdrop-blur">
        <div className="mr-1 min-w-0">
          <p className="truncate text-sm font-semibold">{source}</p>
          <p className="text-xs text-ink/60">
            {progress ? (
              `${progress.done} / ${progress.total} бараа ангилагдлаа`
            ) : (
              <>
                {batch.complete ? `${batch.total} бараа` : `${batch.total} бараанаас ${batch.done} ангилагдсан`} ·{" "}
                <button type="button" onClick={onNew} className="font-semibold text-brand underline-offset-2 hover:underline">
                  Шинэ нэхэмжлэх
                </button>
              </>
            )}
          </p>
        </div>

        <div role="radiogroup" aria-label="Шүүх" className="flex flex-wrap gap-1">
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

        {rows.length > 8 && (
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

        <div className="ml-auto flex flex-wrap items-center gap-2">
          {progress ? (
            <button type="button" onClick={onStop} className={outline}>
              Зогсоох
            </button>
          ) : (
            <>
              {check > 0 && (
                <button type="button" onClick={nextCheck} className={`${outline} border-warn/40 text-warn hover:bg-warn/10`}>
                  Дараагийн мөр <ArrowIcon className="size-3.5 rotate-90" />
                </button>
              )}
              <button type="button" onClick={copyCodes} disabled={!batch.complete} aria-describedby={batch.complete ? undefined : "batch-left"} className={outline} title={noNat > 0 ? `8 оронтой кодуудыг хуулах. ${noNat} мөрөнд код сонгоогүй тул хоосон үлдэнэ.` : "8 оронтой кодуудыг хуулах"}>
                <CopyIcon className="size-3.5" />
                {copied ? (noNat > 0 ? `Хуулсан · ${noNat} дутуу` : "Хуулсан") : "Кодууд"}
              </button>
              <button
                type="button"
                onClick={exportExcel}
                disabled={exporting || history.state === "saving" || !batch.complete}
                aria-describedby={batch.complete ? undefined : "batch-left"}
                title="Нэхэмжлэх, «Мэдүүлэг», «Үндэслэл» хуудастай"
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
            aria-label="Шалгалтын явц"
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

      {progress && waitUntil && <BusyNotice key={waitUntil} until={waitUntil} />}

      {!progress && !batch.complete && (
        <div id="batch-left" role="alert" className="flex flex-col items-start gap-2 rounded-2xl border border-warn/40 bg-warn/[0.06] px-4 py-3.5 text-sm">
          <p className="flex items-start gap-2 font-semibold text-warn">
            <AlertIcon className="mt-0.5 size-4 shrink-0" /> Ангилал бүрэн дуусаагүй байна.
          </p>
          <p>
            {batch.total} бараанаас {batch.done} бараа амжилттай ангилагдсан. Үлдсэн {batch.left} барааг ангилсны дараа Excel татах боломжтой.
          </p>
          {warning && <p className="text-ink/65">Шалтгаан: {warning}</p>}
          <button type="button" onClick={onRetry} className={`${pill} mt-1 bg-brand py-2 text-on-brand hover:bg-brand-strong`}>
            Үлдсэн {batch.left} барааг дахин ангилах
          </button>
        </div>
      )}

      {!progress && batch.complete && check > 0 && (
        <p className="px-2 text-xs text-ink/65">
          {check} барааг нягтлах шаардлагатай. Баталгаажуулаагүй мөрүүд Excel-д «Шалгах» төлөвтэй гарна.
        </p>
      )}

      {/* Always in the page, so screen readers announce the messages when they appear. */}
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
            <CheckIcon className="mt-0.5 size-4 shrink-0 text-brand" /> Түүхэнд хадгалагдлаа.
          </p>
        )}
        {history.state === "error" && (
          <>
            <p className="flex items-start gap-2 font-semibold text-warn">
              <AlertIcon className="mt-0.5 size-4 shrink-0" /> Түүхэнд хадгалж чадсангүй.
            </p>
            <p className="pl-6 break-words text-ink/65">Шалтгаан: {history.message}</p>
            <button type="button" onClick={retrySave} className={`${outline} ml-6`}>
              Дахин хадгалах
            </button>
          </>
        )}
      </div>

      {!progress && (flagCount.length > 0 || toConvert > 0) && (
        <p className="flex flex-wrap gap-x-3 gap-y-1 px-2 text-xs text-ink/65">
          {flagCount.length > 0 && (
            <span>
              Хил дээр:{" "}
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
              <span className="tabular font-semibold text-ink/80">{toConvert}</span> мөрөнд тоог мэдүүлгийн нэгжээр оруулна
            </span>
          )}
        </p>
      )}

      <div className="overflow-hidden rounded-2xl bg-paper">
        {/* Phones: each row becomes a small grid (number · description over code · toggle) so nothing is cut off. */}
        <table className="w-full border-collapse text-left text-sm max-sm:block max-sm:[&_td[colspan='4']]:col-span-2 max-sm:[&_td[colspan='5']]:col-span-full max-sm:[&_tr]:grid max-sm:[&_tr]:grid-cols-[44px_minmax(0,1fr)_44px]">
          <thead className="max-sm:sr-only border-b border-ink/10 text-xs text-ink/60">
            <tr>
              <th scope="col" className="w-12 px-4 py-2.5 font-medium">
                #
              </th>
              <th scope="col" className="px-2 py-2.5 font-medium">
                Барааны тайлбар
              </th>
              <th scope="col" className="w-[230px] px-2 py-2.5 font-medium">
                БТКУС код
              </th>
              <th scope="col" className="hidden w-[120px] px-2 py-2.5 font-medium md:table-cell">
                Төлөв
              </th>
              <th scope="col" className="w-12 px-2 py-2.5">
                <span className="sr-only">Дэлгэрэнгүй</span>
              </th>
            </tr>
          </thead>
          <tbody className="max-sm:block">
            {shown.map(({ row: r, index: i }) => (
              <GoodsRow
                key={`${i}:${r.state}:${r.code}:${r.nat}`}
                i={i}
                r={r}
                open={!!open[i]}
                onToggle={() => setOpen((prev) => ({ ...prev, [i]: !prev[i] }))}
                answer={answer[i] ?? ""}
                onAnswer={(v) => setAnswer((prev) => ({ ...prev, [i]: v }))}
                onReply={(v) => reply(i, v)}
                busy={busy}
                error={rowError[i]}
                onConfirm={() => setRow(i, confirmRow)}
                onNat={(code) => setRow(i, (row) => pickNat(row, code))}
                onCode={(hs6) => setRow(i, (row) => pickCode(row, hs6))}
                onSenior={(to) => setRow(i, (row) => ({ ...row, state: to ? "senior" : "check" }))}
                onQty={(v) => setRow(i, (row) => ({ ...row, declQty: v }))}
              />
            ))}
            {filter === "all" &&
              !needle &&
              pending.map((desc, k) => {
                // The backend works on one chunk of rows at a time; the rest wait their turn.
                const active = !!progress && !waitUntil && k < CHUNK;
                return (
                  <tr key={`p${rows.length + k}`} className="border-b border-ink/10 align-top last:border-b-0">
                    <td className="tabular px-4 py-3 text-ink/45 max-sm:row-span-2 max-sm:px-3">{rows.length + k + 1}</td>
                    <td className="px-2 py-3">
                      <p className={`text-[15px] leading-snug ${active ? "font-medium text-ink/85" : "text-ink/45"}`}>{desc}</p>
                      <div className="mt-1.5">
                        {active ? <AgentStages text={desc} /> : <span className={`text-xs ${progress ? "text-ink/40" : "font-semibold text-warn"}`}>{progress ? "Дараалалд" : "Ангилаагүй"}</span>}
                      </div>
                    </td>
                    <td className="px-2 py-3 max-sm:col-start-2 max-sm:row-start-2 max-sm:pt-0">
                      {active && <span className="inline-block h-5 w-28 animate-pulse rounded-full bg-ink/10" aria-hidden />}
                    </td>
                    <td className="hidden px-2 py-3 md:table-cell">{active && <StatusChip state="pending" />}</td>
                    <td />
                  </tr>
                );
              })}
            {shown.length === 0 && pending.length === 0 && (
              <tr>
                <td colSpan={5} className="px-4 py-10 text-center text-ink/60">
                  Энэ шүүлтэд бараа алга. «Бүгд»-ийг сонгоно уу.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function GoodsRow({
  i,
  r,
  open,
  onToggle,
  answer,
  onAnswer,
  onReply,
  busy,
  error,
  onConfirm,
  onNat,
  onCode,
  onSenior,
  onQty,
}: {
  i: number;
  r: Row;
  open: boolean;
  onToggle: () => void;
  answer: string;
  onAnswer: (v: string) => void;
  onReply: (v: string) => void;
  busy: { index: number; answer: string } | null;
  error?: ClarifyFailure | null;
  onConfirm: () => void;
  onNat: (code: string) => void;
  onCode: (hs6: string) => void;
  onSenior: (to: boolean) => void;
  onQty: (v: string) => void;
}) {
  const nats = natsFor(r.result, r.code);
  const askNat = r.state === "check" && needsNat(r);
  const question = r.state === "check" && !r.edited ? r.result.clarifying_question : null;
  const working = busy?.index === i;
  /** The answer being processed, or the one that failed. */
  const given = working ? busy.answer : error?.answer;
  const retried = !!r.result.steps?.some((s) => {
    const t = stepOf(s).tool;
    return t === "re_search" || t === "lookup_heading";
  });
  const needsWork = r.state === "check";
  // Until an 8-digit code is picked, the current code cannot be approved from here.
  const options = choices(r).filter((c) => !askNat || c.code !== r.code);
  const rival = r.state === "check" && !r.edited ? borderRival(r.result, r.code, r.nat) : null;
  const name = codeName(r);
  const tint = needsWork ? "bg-warn/[0.05]" : "";
  const edge = needsWork ? "shadow-[inset_3px_0_0_var(--color-warn)]" : "";
  const rule = notableRule(r.result.gir_rule);

  return (
    <>
      <tr
        id={`row-${i}`}
        className={`anim-row-in ${r.state === "ready" ? "anim-land-ok" : tint} ${needsWork || open ? "" : "border-b border-ink/10"} align-top`}
      >
        <td className={`tabular px-4 py-3 text-ink/45 max-sm:row-span-2 max-sm:px-3 ${edge}`}>{i + 1}</td>
        <td className="px-2 py-3">
          <p className="text-[15px] leading-snug font-medium">{r.source}</p>
          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-ink/60">
            <span className="md:hidden">
              <StatusChip state={r.state} />
            </span>
            {r.state === "ready" && r.edited && <span>Гараар сонгосон</span>}
            {!r.edited && r.readyBy && READY_LABEL[r.readyBy] && (
              <span className="rounded-full bg-brand/10 px-2 py-0.5 font-semibold text-brand">
                {READY_LABEL[r.readyBy]}
                {r.fromMemory && r.result.code !== r.code ? ` · AI: ${formatCode(r.result.code)}` : ""}
              </span>
            )}
            {!r.edited && rule && <span className="rounded-full bg-ink/[0.05] px-2 py-0.5">{rule}</span>}
            {!r.edited && retried && <span className="rounded-full bg-ink/[0.05] px-2 py-0.5">Дахин хайж зассан</span>}
          </div>
          {r.clarified && (
            <div className="mt-2">
              <ClarifySteps steps={r.clarified} />
            </div>
          )}
        </td>
        <td className="px-2 py-3 max-sm:col-start-2 max-sm:row-start-2 max-sm:pt-0">
          <CodeReveal code={declCode(r)} />
          <p className="mt-0.5 line-clamp-2 text-xs text-ink/60" title={name}>
            {name}
          </p>
          {r.supplierHs && (
            <p className={`mt-0.5 text-xs ${r.supplierHs === r.code ? "text-brand" : "text-ink/50"}`}>
              Нийлүүлэгч: <span className="tabular">{formatCode(r.supplierHs)}</span>
            </p>
          )}
          <Border r={r} i={i} onQty={onQty} />
        </td>
        <td className="hidden px-2 py-3 md:table-cell">
          <StatusChip state={r.state} stamp />
        </td>
        <td className="px-2 py-2.5 text-right max-sm:col-start-3 max-sm:row-start-1">
          <button
            type="button"
            onClick={onToggle}
            aria-expanded={open}
            aria-label={`${i + 1}-р барааны дэлгэрэнгүй`}
            title="Үндэслэл харах, код солих"
            className="rounded-full p-1.5 text-ink/55 hover:bg-ink/5 hover:text-ink"
          >
            <ChevronIcon className={`size-4 transition-transform ${open ? "rotate-180" : ""}`} />
          </button>
        </td>
      </tr>

      {needsWork && (
        <tr id={`work-${i}`} className={`${tint} ${open ? "" : "border-b border-ink/10"}`}>
          <td className={edge} />
          <td colSpan={4} className="anim-expand px-2 pb-3">
            <p className="flex items-start gap-1.5 text-warn">
              <AlertIcon className="mt-0.5 size-3.5 shrink-0" />
              <span>
                <span className="font-semibold">Шалгах: </span>
                {checkReason(r)}
              </span>
            </p>
            {question && (
              <>
                {/* The line above can be about something else, e.g. an earlier approval with another code. */}
                {question !== checkReason(r) && <p className="mt-2 text-sm font-medium">{question}</p>}
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  {(r.result.quick_replies ?? []).map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      disabled={busy !== null}
                      aria-pressed={given === opt}
                      onClick={() => onReply(opt)}
                      className={given === opt ? replyChosen : replyChip}
                    >
                      {opt}
                    </button>
                  ))}
                  <input
                    value={answer}
                    onChange={(e) => onAnswer(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && onReply(answer)}
                    placeholder="эсвэл өөрөө бичих…"
                    aria-label="Тодруулга бичих"
                    disabled={busy !== null}
                    className="min-w-0 flex-1 basis-[180px] rounded-full border border-ink/20 bg-paper px-3 py-1.5 text-sm focus:border-brand focus:outline-2 focus:outline-brand/25 disabled:opacity-50"
                  />
                  <button type="button" disabled={busy !== null || !answer.trim()} onClick={() => onReply(answer)} className={replyChip}>
                    Илгээх
                  </button>
                </div>
              </>
            )}
            {working && (
              <div className="mt-2">
                <Answering answer={busy.answer} />
              </div>
            )}
            {question && error && (
              <div className="mt-2">
                <ClarifyError failure={error} onRetry={busy === null ? () => onReply(error.answer) : undefined} />
              </div>
            )}
            {askNat && (
              <div className="mt-2 flex flex-wrap gap-2">
                {nats.map((n) => (
                  <button key={n.code} type="button" onClick={() => onNat(n.code)} className={`${replyChip} text-left font-normal`}>
                    <span className="tabular font-semibold">{formatNatCode(n.code)}</span>
                    <span className="ml-1.5 text-ink/70">{n.mn}</span>
                  </button>
                ))}
              </div>
            )}
            {r.memory && r.memory.code === r.code && !r.edited && (
              <p className="mt-2 flex flex-wrap items-center gap-2 text-sm text-ink/75">
                <span>
                  {r.memory.similar ? "Төстэй" : "Энэ"} барааг өмнө <span className="tabular font-semibold">{formatCode(r.memory.code)}</span> гэж баталсан
                  {r.memory.similar ? `: «${r.memory.description}»` : "."}
                </span>
                {!askNat && (
                  <button type="button" onClick={onConfirm} className={replyChip}>
                    Үүнийг авах
                  </button>
                )}
              </p>
            )}
            {options.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-2">
                {options.map(({ code, who }) => {
                  const c = r.result.candidates.find((x) => x.hs6 === code);
                  const fl = codeFlags(r.result, code, code === r.code ? r.nat : null);
                  const path = (c?.text_mn || c?.text || "").split(" > ");
                  const nats = c?.nat_codes ?? [];
                  const leaf = (nats.length === 1 ? nats[0].mn : "") || path[path.length - 1];
                  const label = [leaf, (path[1] ?? "").replace(/\.$/, "")].filter(Boolean).join(" · ");
                  return (
                    <button
                      key={code}
                      type="button"
                      onClick={() => (code === r.code ? onConfirm() : onCode(code))}
                      className={`${replyChip} text-left font-normal`}
                    >
                      <span className="mr-1.5 text-xs text-ink/55">{who}</span>
                      <span className="tabular font-semibold">{formatCode(code)}</span>
                      {label && (
                        <span className="ml-1.5 text-ink/75" title={label}>
                          {label.length > 70 ? `${label.slice(0, 70)}…` : label}
                        </span>
                      )}
                      {rival && (
                        <span className="ml-1.5 text-xs text-ink/55">
                          · {fl.length ? fl.map((f) => FLAG_LABEL[f]).join(", ") : "хил дээр нэмэлт шаардлагагүй"}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
            <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
              {!askNat && options.length === 0 && (
                <button type="button" onClick={onConfirm} className="rounded-full bg-brand px-4 py-1.5 font-semibold text-on-brand hover:bg-brand-strong">
                  Зөв
                </button>
              )}
              <CodePicker r={r} i={i} onCode={onCode} />
              {!askNat && <NatPicker r={r} i={i} onNat={onNat} />}
              <button type="button" onClick={() => onSenior(true)} className="text-ink/65 underline-offset-4 hover:underline">
                Ахлахад илгээх
              </button>
            </div>
          </td>
        </tr>
      )}

      {open && (
        <tr className="border-b border-ink/10 bg-ink/[0.02]">
          <td />
          <td colSpan={4} className="anim-expand px-2 pt-1 pb-4">
            <Why row={r} />
            {!needsWork && (
              <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
                <CodePicker r={r} i={i} onCode={onCode} />
                <NatPicker r={r} i={i} onNat={onNat} />
                {r.state === "senior" ? (
                  <button type="button" onClick={() => onSenior(false)} className="text-ink/65 underline-offset-4 hover:underline">
                    Ахлахаас буцаах
                  </button>
                ) : (
                  <button type="button" onClick={() => onSenior(true)} className="text-ink/65 underline-offset-4 hover:underline">
                    Ахлахад илгээх
                  </button>
                )}
              </div>
            )}
          </td>
        </tr>
      )}
    </>
  );
}

/** Border paperwork for the chosen code, and the quantity in the unit the declaration needs. */
function Border({ r, i, onQty }: { r: Row; i: number; onQty: (v: string) => void }) {
  const flags = codeFlags(r.result, r.code, r.nat);
  const apta = aptaApplies(natsFor(r.result, r.code), r.line?.origin);
  const q = declQuantity(r);
  const invoiceQty = [r.line?.qty, r.line?.unit].filter(Boolean).join(" ");
  const ask = q.unit && invoiceQty && (q.needsInput || r.declQty !== undefined);
  if (!flags.length && !apta && !ask) return null;
  return (
    <div className="mt-1.5 flex flex-col gap-1.5">
      {(flags.length > 0 || apta) && (
        <div className="flex flex-wrap gap-1">
          {flags.map((f) => (
            <span key={f} title={FLAG_HINT[f]} className="rounded-full bg-ink/[0.06] px-2 py-0.5 text-[11px] font-semibold text-ink/75">
              {FLAG_LABEL[f]}
            </span>
          ))}
          {apta && (
            <span
              title="Гарал үүслийн гэрчилгээтэй бол APTA-ийн хөнгөлөлттэй тариф"
              className="rounded-full bg-brand/10 px-2 py-0.5 text-[11px] font-semibold text-brand"
            >
              APTA
            </span>
          )}
        </div>
      )}
      {ask && (
        <label className="flex flex-wrap items-center gap-1.5 text-xs text-ink/65">
          <span>
            {invoiceQty} → {unitLabel(q.unit)}:
          </span>
          <input
            inputMode="decimal"
            value={r.declQty ?? ""}
            onChange={(e) => onQty(e.target.value)}
            aria-label={`${i + 1}-р барааны тоо, ${unitBy(q.unit)}`}
            placeholder="тоо"
            className={`tabular w-20 rounded-md border bg-paper px-2 py-0.5 text-xs text-ink focus:border-brand focus:outline-2 focus:outline-brand/25 ${
              r.declQty ? "border-ink/20" : "border-warn/50"
            }`}
          />
        </label>
      )}
    </div>
  );
}

function CodePicker({ r, i, onCode }: { r: Row; i: number; onCode: (hs6: string) => void }) {
  return (
    <label className="inline-flex max-w-full flex-wrap items-center gap-1.5 text-ink/70">
      <span>Өөр код:</span>
      <select
        aria-label={`${i + 1}-р барааны код солих`}
        value={r.code}
        onChange={(e) => onCode(e.target.value)}
        className="tabular max-w-[min(280px,100%)] truncate rounded-lg border border-ink/20 bg-paper px-2 py-1 text-sm focus:border-brand focus:outline-2 focus:outline-brand/25"
      >
        {r.result.candidates.map((c) => (
          <option key={c.hs6} value={c.hs6}>
            {formatCode(c.hs6)} — {leafText(c.text_mn || c.text).slice(0, 50)}
          </option>
        ))}
      </select>
    </label>
  );
}

/** Change an 8-digit code that was already picked. Hidden when there is nothing to choose. */
function NatPicker({ r, i, onNat }: { r: Row; i: number; onNat: (code: string) => void }) {
  const nats = natsFor(r.result, r.code);
  if (nats.length < 2) return null;
  return (
    <label className="inline-flex max-w-full flex-wrap items-center gap-1.5 text-ink/70">
      <span>8 оронтой код:</span>
      <select
        aria-label={`${i + 1}-р барааны 8 оронтой код`}
        value={r.nat ?? ""}
        onChange={(e) => onNat(e.target.value)}
        className="tabular max-w-[min(280px,100%)] truncate rounded-lg border border-ink/20 bg-paper px-2 py-1 text-sm focus:border-brand focus:outline-2 focus:outline-brand/25"
      >
        {!r.nat && <option value="">Сонгоно уу</option>}
        {nats.map((n) => (
          <option key={n.code} value={n.code}>
            {formatNatCode(n.code)} — {n.mn.slice(0, 50)}
          </option>
        ))}
      </select>
    </label>
  );
}

function Why({ row }: { row: Row }) {
  const r = row.result;
  const cand = r.candidates.find((c) => c.hs6 === row.code);
  const path = codePath(row.code, cand?.text_mn || cand?.text || r.code_text);
  const nats = natsFor(r, row.code);
  return (
    <div className="flex flex-col gap-2 text-sm text-ink/80">
      {row.fromMemory && !row.edited && (
        <p className="font-medium text-brand">Энэ барааг өмнө {formatCode(row.code)} кодоор баталсан, AI одоо ижил код гаргасан.</p>
      )}
      <p>{row.edited ? `Санал болгосон ${formatCode(r.code)} кодыг гараар өөрчилсөн.` : r.reason}</p>
      <p className="text-xs text-ink/60">{path.map((s) => `${s.level} ${s.code}: ${s.text}`).join(" › ")}</p>
      <p className="text-xs text-ink/60">
        {r.gir_rule && `Ангиллын дүрэм: ${r.gir_rule}`}
        {r.confidence != null && ` · Тохирох магадлал ${Math.round(r.confidence * 100)}%`}
        {nats[0] && (
          <>
            {" · "}
            <a href={gaaliUrl(nats[0].gaali_id)} target="_blank" rel="noreferrer" className="text-brand hover:underline">
              gaali.mn дээр харах ↗
            </a>
          </>
        )}
      </p>
      {r.steps && r.steps.length > 0 && (
        <ol className="flex flex-wrap gap-x-3 gap-y-1 border-t border-ink/10 pt-2 text-xs text-ink/65">
          {r.steps.map((raw, k) => {
            const s = stepOf(raw);
            return (
              <li key={k}>
                {k + 1}. {s.tool ? `${TOOL_LABEL[s.tool] ?? s.tool}: ` : ""}
                {s.summary}
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
