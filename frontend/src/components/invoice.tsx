"use client";

import { useRef, useState } from "react";
import { ApiError, classify, classifyChunked, MAX_LINES, type AgentStep, type ClassifyResult, type NatCode } from "@/lib/api";
import { saveDecisions } from "@/lib/decisions";
import { codePath, formatCode, formatNatCode, gaaliUrl, leafText } from "@/lib/hs";
import { extractColumnLines, parseInvoiceFile, type ParsedSheet } from "@/lib/spreadsheet";
import { AlertIcon, CheckIcon, ChevronIcon, CopyIcon, UploadIcon } from "./icons";

const SAMPLE = `Men's cotton knit T-shirt, short sleeve
Эрэгтэй хөвөн цамц
Laptop computer 15.6", 1.8 kg
Тахианы хөлдөөсөн мах
Portland cement, grey, 50 kg bags
LED light bulbs, E27, 9W`;

const SAMPLE_CSV = [
  ["No", "Supplier", "Product Description", "Qty", "Unit Price USD", "Total USD"].join(","),
  ["1", "Demo Textile Co.", '"Men\'s 100% cotton knitted T-shirt, short sleeve"', "500", "4.50", "2250"].join(","),
  ["2", "Demo Textile Co.", '"Эрэгтэй хөвөн цамц"', "300", "6.00", "1800"].join(","),
  ["3", "Demo Tech Ltd.", '"Laptop computer 15.6 inch, 1.8 kg"', "20", "620.00", "12400"].join(","),
  ["4", "Demo Foods", '"Тахианы хөлдөөсөн мах"', "2000", "2.10", "4200"].join(","),
  ["5", "Demo Materials", '"Портланд цемент, саарал, 50 кг уут"', "400", "7.20", "2880"].join(","),
  ["6", "Demo Lighting", '"LED light bulbs, E27 base, 9W warm white"', "1000", "1.10", "1100"].join(","),
  ["7", "Demo Electronics", '"Ухаалаг гар утас, 5G, 256GB"', "40", "310.00", "12400"].join(","),
].join("\n");

type RowState = "ready" | "check" | "senior";
type Filter = "all" | "check" | "ready";
type Row = {
  result: ClassifyResult;
  code: string;
  nat: string | null;
  state: RowState;
  edited: boolean;
  clarified?: { answer: string; prevCode: string };
};

type State =
  | { status: "idle" }
  | { status: "loading"; done: number; total: number; rows: Row[] }
  | { status: "done"; rows: Row[]; stopped?: boolean; warning?: string }
  | { status: "error"; message: string };

type UploadInfo = { sheet: ParsedSheet; column: number; skipHeader: boolean };

const pill =
  "rounded-full px-[22px] py-[11px] text-sm font-semibold transition-colors outline-offset-2 focus-visible:outline-2 focus-visible:outline-brand disabled:cursor-not-allowed disabled:opacity-50";

const TOOL_LABEL: Record<string, string> = {
  translate: "Орчуулга",
  search_btkus: "Хайлт",
  gaali_notes: "gaali.mn тайлбар",
  re_search: "Дахин хайлт",
  gir_decide: "Шийдвэр",
};

function lines(text: string): string[] {
  return text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
}

function natsFor(result: ClassifyResult, hs6: string): NatCode[] {
  const cand = result.candidates.find((c) => c.hs6 === hs6);
  return cand?.nat_codes ?? (hs6 === result.code ? result.nat_codes ?? [] : []);
}

function newRow(result: ClassifyResult): Row {
  const nats = natsFor(result, result.code);
  const nat = nats.length === 1 ? nats[0].code : null;
  const aiSure = result.decided_by === "agent" && !result.needs_review;
  return { result, code: result.code, nat, state: aiSure && (nat || nats.length === 0) ? "ready" : "check", edited: false };
}

/** Why a row needs the clerk, in plain words. */
function checkReason(row: Row): string {
  if (row.state !== "check") return "";
  if (row.result.clarifying_question && !row.edited) return row.result.clarifying_question;
  if (natsFor(row.result, row.code).length > 1 && !row.nat) return "Энэ кодод 8 оронтой хэд хэдэн код бий. Аль нь болохыг сонгоно уу.";
  if (row.result.decided_by !== "agent") return "AI шийдэж чадсангүй. Кодыг шалгаж, зөв бол «Зөв» дарна уу.";
  return "AI эргэлзэж байна. Кодыг шалгаж, зөв бол «Зөв» дарна уу, буруу бол өөр код сонгоно уу.";
}

/** Short code name a clerk can read: national leaf, then its heading ("Хөвөн · … цамц"). */
function codeName(r: Row): string {
  const cand = r.result.candidates.find((c) => c.hs6 === r.code);
  const path = (cand?.text_mn || cand?.text || r.result.code_text).split(" > ");
  const heading = (path[1] ?? "").replace(/\.$/, "");
  const leaf = natsFor(r.result, r.code).find((n) => n.code === r.nat)?.mn || path[path.length - 1];
  return heading && leaf.length < 40 ? `${leaf} · ${heading}` : leaf;
}

function declCode(row: Row): string {
  return row.nat ? formatNatCode(row.nat) : formatCode(row.code);
}

function stepOf(raw: AgentStep): { tool?: string; summary: string } {
  return typeof raw === "string" ? { summary: raw } : raw;
}

function download(name: string, csv: string) {
  const url = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" }));
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  a.click();
  URL.revokeObjectURL(url);
}

export function Invoice() {
  const [text, setText] = useState("");
  const [upload, setUpload] = useState<UploadInfo | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [showPaste, setShowPaste] = useState(false);
  const [state, setState] = useState<State>({ status: "idle" });
  const fileRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  const items = lines(text);
  const tooMany = items.length > MAX_LINES;
  const rows = state.status === "done" || state.status === "loading" ? state.rows : [];
  const pending = rows.filter((r) => r.state === "check").length;
  const step = rows.length === 0 ? 1 : pending > 0 ? 2 : state.status === "done" ? 3 : 1;

  async function handleFile(file: File | undefined) {
    if (!file) return;
    setUploadError(null);
    try {
      const sheet = await parseInvoiceFile(file);
      const extracted = extractColumnLines(sheet, sheet.defaultColumn, sheet.defaultSkipHeader);
      if (extracted.length === 0) {
        setUploadError("Файлаас барааны тайлбар олдсонгүй.");
        return;
      }
      setUpload({ sheet, column: sheet.defaultColumn, skipHeader: sheet.defaultSkipHeader });
      setText(extracted.join("\n"));
      setState({ status: "idle" });
    } catch (e) {
      setUploadError(e instanceof Error ? e.message : "Файлыг уншиж чадсангүй.");
    }
  }

  function changeColumn(column: number, skipHeader: boolean) {
    if (!upload) return;
    setUpload({ ...upload, column, skipHeader });
    setText(extractColumnLines(upload.sheet, column, skipHeader).join("\n"));
    setState({ status: "idle" });
  }

  async function run() {
    if (items.length === 0 || tooMany) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setState({ status: "loading", done: 0, total: items.length, rows: [] });
    // Append new rows only, so edits made while the rest is still streaming are kept.
    const merge = (prev: State, results: ClassifyResult[]): Row[] => {
      const kept = prev.status === "loading" || prev.status === "done" ? prev.rows : [];
      return [...kept, ...results.slice(kept.length).map(newRow)];
    };
    try {
      const results = await classifyChunked(items, {
        k: 15,
        chunkSize: 6, // backend/agent.py runs 6 rows in parallel per request
        signal: controller.signal,
        onProgress: (done, total, soFar) => {
          setState((prev) => ({ status: "loading", done, total, rows: merge(prev, soFar) }));
        },
      });
      setState((prev) => ({ status: "done", rows: merge(prev, results), stopped: controller.signal.aborted }));
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") {
        setState((prev) =>
          prev.status === "loading" && prev.rows.length > 0 ? { status: "done", rows: prev.rows, stopped: true } : { status: "idle" },
        );
        return;
      }
      const msg = e instanceof ApiError || e instanceof Error ? e.message : String(e);
      setState((prev) =>
        prev.status === "loading" && prev.rows.length > 0
          ? { status: "done", rows: prev.rows, stopped: true, warning: msg }
          : { status: "error", message: msg },
      );
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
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
    const prevCode = declCode(prevRow);
    const next = await classify(`${prevRow.result.description} (${answer})`, 15);
    setRow(i, () => ({ ...newRow(next), clarified: { answer, prevCode } }));
  }

  function clearAll() {
    abortRef.current?.abort();
    setText("");
    setUpload(null);
    setUploadError(null);
    setShowPaste(false);
    setState({ status: "idle" });
    if (fileRef.current) fileRef.current.value = "";
  }

  return (
    <div className="flex w-full max-w-[1040px] flex-col gap-5">
      <div className="flex flex-col gap-1.5 text-center">
        <h1 className="text-[30px] font-bold md:text-[32px]">Нэхэмжлэхийн БТКУС код</h1>
        <p className="mx-auto max-w-[640px] text-[15px] text-ink/70">
          Нийлүүлэгчийн нэхэмжлэхийг оруулахад бараа бүрт гаалийн мэдүүлэгт бичих 8 оронтой код гарна.
        </p>
      </div>

      <ol aria-label="Алхмууд" className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        {["Нэхэмжлэхээ оруулна", "Шар мөрүүдийг шийднэ", "Excel татаж мэдүүлэгтээ хуулна"].map((label, idx) => {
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
                  current ? "bg-brand text-white" : done ? "bg-brand/15 text-brand" : "bg-ink/10 text-ink/60"
                }`}
              >
                {done ? <CheckIcon className="size-3.5" /> : n}
              </span>
              {label}
            </li>
          );
        })}
      </ol>

      {state.status === "done" || state.status === "loading" ? (
        <div className="flex flex-wrap items-center gap-3 rounded-3xl bg-ink/[0.03] px-5 py-3 text-sm">
          <UploadIcon className="size-4 text-brand" />
          <span className="font-semibold">{upload ? upload.sheet.fileName : "Хуулж тавьсан жагсаалт"}</span>
          <span className="text-ink/65">· {items.length} бараа</span>
          <button
            type="button"
            onClick={clearAll}
            className="ml-auto rounded-full border border-ink/20 bg-white px-4 py-1.5 font-semibold hover:bg-ink/5"
          >
            Шинэ нэхэмжлэх
          </button>
        </div>
      ) : (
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
            } ${dragging ? "border-brand bg-brand/[0.06]" : "border-ink/20 bg-white"}`}
          >
            <input
              ref={fileRef}
              type="file"
              accept=".xlsx,.csv,.tsv,.txt"
              className="sr-only"
              id="invoice-file"
              onChange={(e) => handleFile(e.target.files?.[0])}
            />
            {upload ? (
              <p className="text-[15px] font-semibold">
                {upload.sheet.fileName}
                <span className="ml-2 font-normal text-ink/65">· {items.length} бараа</span>
              </p>
            ) : (
              <>
                <UploadIcon className="size-6 text-brand" />
                <p className="text-[16px] font-semibold">Excel эсвэл CSV нэхэмжлэхээ энд чирж оруулна уу</p>
                <p className="text-sm text-ink/65">
                  Үнэ, нийлүүлэгчийн нэр таны компьютерт үлдэнэ. Зөвхөн барааны тайлбар илгээгдэнэ.
                </p>
              </>
            )}
            <label
              htmlFor="invoice-file"
              className="mt-1 cursor-pointer rounded-full border border-ink/20 bg-white px-4 py-2 text-sm font-semibold hover:bg-ink/5"
            >
              {upload ? "Өөр файл" : "Файл сонгох"}
            </label>
          </div>

          {upload && upload.sheet.columns.length > 1 && (
            <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-white px-4 py-2.5 text-sm text-ink/75">
              <label htmlFor="desc-col">Барааны тайлбар аль баганад байна:</label>
              <select
                id="desc-col"
                value={upload.column}
                onChange={(e) => changeColumn(Number(e.target.value), upload.skipHeader)}
                className="max-w-[280px] truncate rounded-lg border border-ink/20 bg-white px-2.5 py-1 text-sm font-semibold text-ink focus:border-brand focus:outline-2 focus:outline-brand/25"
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
                  onChange={(e) => changeColumn(upload.column, e.target.checked)}
                  className="accent-brand"
                />
                Эхний мөр гарчиг
              </label>
            </div>
          )}

          {uploadError && (
            <p role="alert" className="flex items-center gap-2 text-sm text-warn">
              <AlertIcon className="size-4" /> {uploadError}
            </p>
          )}

          {!upload && (showPaste || text) && (
            <>
              <label htmlFor="lines" className="text-sm text-ink/70">
                Барааны тайлбаруудаа хуулж тавина уу, нэг мөрөнд нэг бараа:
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
                className="w-full resize-y rounded-2xl border border-ink/20 bg-white px-4 py-3 text-[15px] leading-6 placeholder:text-ink/45 focus:border-brand focus:outline-2 focus:outline-brand/25"
              />
            </>
          )}

          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
            {!text && !upload && (
              <>
                <button type="button" onClick={() => setShowPaste(true)} className="text-ink/75 underline-offset-4 hover:underline">
                  Эсвэл тайлбар хуулж тавих
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowPaste(true);
                    setText(SAMPLE);
                  }}
                  className="font-semibold text-brand underline-offset-4 hover:underline"
                >
                  Жишээгээр турших
                </button>
                <button
                  type="button"
                  onClick={() => download("jinchin-jishee-nekhemjlekh.csv", SAMPLE_CSV)}
                  className="text-ink/75 underline-offset-4 hover:underline"
                >
                  Жишээ нэхэмжлэх татах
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
              onClick={run}
              disabled={items.length === 0 || tooMany}
              className={`${pill} ml-auto bg-brand text-white hover:bg-brand-strong`}
            >
              Код олох
            </button>
          </div>
        </div>
      )}

      <div aria-live="polite" className="contents">
        {state.status === "loading" && (
          <>
            <div role="status" className="flex flex-col gap-3 rounded-3xl bg-ink/[0.03] p-5">
              <div className="flex flex-wrap items-center gap-3 text-sm font-medium text-ink/75">
                <span className="inline-flex items-center gap-2">
                  <span className="size-2 animate-pulse rounded-full bg-brand" aria-hidden />
                  {state.done} / {state.total} бараа · агент орчуулж, 5,613 кодоос шүүж, GIR дүрмээр шалгаж байна…
                </span>
                <button
                  type="button"
                  onClick={() => abortRef.current?.abort()}
                  className="ml-auto rounded-full border border-ink/20 bg-white px-3 py-1 text-xs font-semibold text-ink/75 hover:bg-ink/5"
                >
                  Зогсоох
                </button>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-ink/10">
                <div
                  className="h-full rounded-full bg-brand transition-all duration-300"
                  style={{ width: `${Math.max(8, Math.round((state.done / Math.max(state.total, 1)) * 100))}%` }}
                />
              </div>
            </div>
          </>
        )}

        {state.status === "error" && (
          <div role="alert" className="flex items-center gap-2 rounded-3xl bg-warn/[0.06] p-6 text-[15px]">
            <AlertIcon className="size-4 text-warn" />
            <span className="font-semibold text-warn">Код олж чадсангүй.</span> {state.message}
          </div>
        )}

      </div>

      {(state.status === "loading" || state.status === "done") && state.rows.length > 0 && (
        <Results
          rows={state.rows}
          streaming={state.status === "loading"}
          stopped={state.status === "done" && state.stopped}
          warning={state.status === "done" ? state.warning : undefined}
          setRow={setRow}
          onClarify={clarifyRow}
        />
      )}
    </div>
  );
}

function Results({
  rows,
  stopped,
  warning,
  streaming,
  setRow,
  onClarify,
}: {
  rows: Row[];
  stopped?: boolean;
  warning?: string;
  streaming?: boolean;
  setRow: (i: number, next: (r: Row) => Row) => void;
  onClarify: (i: number, answer: string) => Promise<void>;
}) {
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<Record<number, boolean>>({});
  const [editing, setEditing] = useState<Record<number, boolean>>({});
  const [answer, setAnswer] = useState<Record<number, string>>({});
  const [busy, setBusy] = useState<{ index: number; answer: string } | null>(null);
  const [rowError, setRowError] = useState<Record<number, string>>({});
  const [copied, setCopied] = useState(false);
  const [saved, setSaved] = useState<Record<number, string>>({});
  const [saveNote, setSaveNote] = useState<string | null>(null);

  const ready = rows.filter((r) => r.state === "ready").length;
  const check = rows.filter((r) => r.state === "check").length;
  const senior = rows.filter((r) => r.state === "senior").length;

  const needle = query.trim().toLowerCase();
  const shown = rows
    .map((row, index) => ({ row, index }))
    .filter(
      ({ row }) =>
        (filter === "all" || (filter === "check" ? row.state !== "ready" : row.state === "ready")) &&
        (!needle || row.result.description.toLowerCase().includes(needle) || row.code.startsWith(needle.replaceAll(".", ""))),
    );

  async function reply(i: number, text: string) {
    const a = text.trim();
    if (!a || busy !== null) return;
    setBusy({ index: i, answer: a });
    setRowError((prev) => ({ ...prev, [i]: "" }));
    try {
      await onClarify(i, a);
      setAnswer((prev) => ({ ...prev, [i]: "" }));
    } catch (e) {
      setRowError((prev) => ({ ...prev, [i]: e instanceof Error ? e.message : "Дахин ангилж чадсангүй." }));
    } finally {
      setBusy(null);
    }
  }

  function changeCode(i: number, hs6: string) {
    setRow(i, (r) => {
      const nats = natsFor(r.result, hs6);
      const nat = nats.length === 1 ? nats[0].code : null;
      return { ...r, code: hs6, nat, edited: true, state: nat || nats.length === 0 ? "ready" : "check" };
    });
  }

  async function exportExcel() {
    const esc = (v: string) => `"${(/^[=+\-@]/.test(v) ? `'${v}` : v).replaceAll('"', '""')}"`;
    const label: Record<RowState, string> = { ready: "Бэлэн", check: "Шалгах", senior: "Ахлахад илгээсэн" };
    const csv = [
      ["№", "Барааны тайлбар", "БТКУС код", "Кодын нэр (gaali.mn)", "Төлөв", "Тэмдэглэл"].join(","),
      ...rows.map((r, i) => {
        const name = codeName(r);
        const code = r.nat ? formatNatCode(r.nat) : `${formatCode(r.code)} (8 орон сонгоогүй)`;
        const note = r.state === "check" ? checkReason(r) : r.edited ? `Гараар зассан (AI: ${formatCode(r.result.code)})` : "";
        return [i + 1, esc(r.result.description), esc(code), esc(name), label[r.state], esc(note)].join(",");
      }),
    ].join("\n");
    download("jinchin-btkus-kod.csv", csv);

    // Keep a history of what the clerk exported: ready -> accepted, sent to senior -> review.
    const changed = rows
      .map((r, i) => ({ r, i, sig: `${r.code}|${r.state}` }))
      .filter(({ r, i, sig }) => r.state !== "check" && saved[i] !== sig);
    if (changed.length === 0) return;
    try {
      await saveDecisions(
        changed.map(({ r }) => ({
          description: r.result.description,
          suggested_code: r.result.code,
          chosen_code: r.code,
          status: r.state === "senior" ? "review" : "accepted",
          candidates: r.result.candidates,
        })),
      );
      setSaved((prev) => ({ ...prev, ...Object.fromEntries(changed.map(({ i, sig }) => [i, sig])) }));
      setSaveNote("Түүхэнд хадгалагдлаа.");
    } catch {
      setSaveNote("Түүхэнд хадгалж чадсангүй. Excel файл татагдсан.");
    }
  }

  async function copyCodes() {
    try {
      await navigator.clipboard.writeText(rows.map((r) => r.nat ?? r.code).join("\n"));
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {}
  }

  return (
    <section aria-label="Үр дүн" className="flex flex-col gap-4 rounded-3xl bg-ink/[0.03] p-4 md:p-6">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        <p className="text-[15px] font-semibold">
          {check > 0 ? `${check} бараа таны шийдвэрийг хүлээж байна.` : "Бүх бараа бэлэн. Excel татаж мэдүүлэгтээ хуулна уу."}
        </p>
        <div className="flex flex-wrap gap-3 text-sm">
          <span className="inline-flex items-center gap-1.5 text-brand">
            <CheckIcon className="size-4" /> Бэлэн {ready}
          </span>
          <span className="inline-flex items-center gap-1.5 text-warn">
            <AlertIcon className="size-4" /> Шалгах {check}
          </span>
          {senior > 0 && <span className="text-ink/65">Ахлахад {senior}</span>}
        </div>
      </div>

      {stopped && (
        <p className="text-xs text-warn">
          {warning
            ? `${rows.length} бараа боловсруулагдсан, үлдсэн хэсэгт алдаа гарлаа: ${warning}`
            : `Зогсоосон тул зөвхөн ${rows.length} барааг харуулж байна.`}
        </p>
      )}

      {rows.length > 8 && (
        <div className="flex flex-wrap items-center gap-2.5">
          <div role="radiogroup" aria-label="Шүүх" className="flex flex-wrap gap-1">
            {(
              [
                { id: "all", label: `Бүгд (${rows.length})` },
                { id: "check", label: `Шалгах (${check + senior})` },
                { id: "ready", label: `Бэлэн (${ready})` },
              ] as const
            ).map((f) => (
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
                {f.label}
              </button>
            ))}
          </div>
          <label htmlFor="inv-search" className="sr-only">
            Хайх
          </label>
          <input
            id="inv-search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Бараа эсвэл код хайх…"
            className="w-full rounded-full border border-ink/20 bg-white px-3.5 py-1.5 text-xs placeholder:text-ink/45 focus:border-brand focus:outline-2 focus:outline-brand/25 sm:w-52"
          />
        </div>
      )}

      <ul className="flex flex-col gap-2">
        {shown.map(({ row: r, index: i }) => {
          const nats = natsFor(r.result, r.code);
          const name = codeName(r);
          const reason = checkReason(r);
          const askNat = r.state === "check" && nats.length > 1 && !r.nat;
          const question = r.state === "check" && !r.edited ? r.result.clarifying_question : null;
          const isOpen = !!open[i];
          const showEdit = r.state !== "ready" || !!editing[i];
          const retried = !!r.result.steps?.some((s) => stepOf(s).tool === "re_search");
          const tone =
            r.state === "ready" ? "border-brand/25" : r.state === "check" ? "border-warn/40 bg-warn/[0.03]" : "border-ink/15";

          return (
            <li key={i} className={`flex flex-col gap-3 rounded-2xl border bg-white p-4 ${tone}`}>
              <div className="flex flex-wrap items-start gap-x-4 gap-y-2">
                <span className="tabular w-6 pt-0.5 text-sm text-ink/45">{i + 1}</span>
                <div className="min-w-0 flex-1 basis-[260px]">
                  <p className="font-medium">{r.result.description}</p>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-sm">
                    {r.state === "ready" && (
                      <span className="inline-flex items-center gap-1 font-semibold text-brand">
                        <CheckIcon className="size-3.5" /> Бэлэн
                        {r.edited && <span className="font-normal text-ink/60"> · гараар сонгосон</span>}
                        {!r.edited && r.clarified && (
                          <span className="font-normal text-ink/65">
                            {" "}· «{r.clarified.answer}» тодруулгаар
                            {r.clarified.prevCode !== declCode(r) ? ` (${r.clarified.prevCode} → ${declCode(r)})` : " баталгаажлаа"}
                          </span>
                        )}
                      </span>
                    )}
                    {r.state === "senior" && <span className="font-semibold text-ink/65">Ахлах зуучлагчид илгээсэн</span>}
                    {r.state === "check" && (
                      <span className="inline-flex items-start gap-1 text-warn">
                        <AlertIcon className="mt-0.5 size-3.5 shrink-0" />
                        <span>
                          <span className="font-semibold">Шалгах: </span>
                          {reason}
                        </span>
                      </span>
                    )}
                    {!r.edited && r.result.gir_rule && (
                      <span className="rounded-full bg-ink/[0.05] px-2 py-0.5 text-[11px] font-medium text-ink/65">
                        {r.result.gir_rule}
                      </span>
                    )}
                    {!r.edited && retried && (
                      <span className="rounded-full bg-ink/[0.05] px-2 py-0.5 text-[11px] font-medium text-ink/65">
                        Дахин хайж зассан
                      </span>
                    )}
                  </div>
                </div>
                <div className="flex min-w-[220px] flex-col items-start gap-1 sm:items-end">
                  <span className="tabular text-[22px] leading-none font-bold">{declCode(r)}</span>
                  <span className="line-clamp-2 max-w-[300px] text-xs text-ink/65 sm:text-right">{name}</span>
                </div>
              </div>

              {question && (
                <div className="flex flex-col gap-2 pl-10">
                  <div className="flex flex-wrap items-center gap-2">
                    {(r.result.quick_replies ?? []).map((opt) => (
                      <button
                        key={opt}
                        type="button"
                        disabled={busy !== null}
                        onClick={() => reply(i, opt)}
                        className="rounded-full border border-brand/40 bg-white px-3.5 py-1.5 text-sm font-semibold text-brand hover:bg-brand hover:text-white disabled:opacity-50"
                      >
                        {opt}
                      </button>
                    ))}
                    <input
                      value={answer[i] ?? ""}
                      onChange={(e) => setAnswer((prev) => ({ ...prev, [i]: e.target.value }))}
                      onKeyDown={(e) => e.key === "Enter" && reply(i, answer[i] ?? "")}
                      placeholder="эсвэл өөрөө бичих…"
                      disabled={busy !== null}
                      className="min-w-0 flex-1 basis-[160px] rounded-full border border-ink/20 px-3 py-1.5 text-sm focus:border-brand focus:outline-2 focus:outline-brand/25"
                    />
                  </div>
                  {busy?.index === i && (
                    <p role="status" className="inline-flex items-center gap-2 text-xs font-medium text-brand">
                      <span className="size-1.5 animate-pulse rounded-full bg-brand" aria-hidden />
                      Агент «{busy.answer}» мэдээллээр дахин ангилж байна…
                    </p>
                  )}
                  {rowError[i] && (
                    <p role="alert" className="text-xs text-warn">
                      {rowError[i]}
                    </p>
                  )}
                </div>
              )}

              {askNat && (
                <div className="flex flex-wrap gap-2 pl-10">
                  {nats.map((n) => (
                    <button
                      key={n.code}
                      type="button"
                      onClick={() => setRow(i, (row) => ({ ...row, nat: n.code, state: "ready" }))}
                      className="rounded-full border border-brand/40 bg-white px-3.5 py-1.5 text-left text-sm hover:bg-brand/5"
                    >
                      <span className="tabular font-semibold">{formatNatCode(n.code)}</span>
                      <span className="ml-1.5 text-ink/70">{n.mn}</span>
                    </button>
                  ))}
                </div>
              )}

              <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pl-10 text-sm">
                {r.state === "check" && !askNat && (
                  <button
                    type="button"
                    onClick={() => setRow(i, (row) => ({ ...row, state: "ready" }))}
                    className="rounded-full bg-brand px-4 py-1.5 font-semibold text-white hover:bg-brand-strong"
                  >
                    Зөв
                  </button>
                )}
                {!showEdit && (
                  <button
                    type="button"
                    onClick={() => setEditing((prev) => ({ ...prev, [i]: true }))}
                    className="text-ink/65 underline-offset-4 hover:underline"
                  >
                    Засах
                  </button>
                )}
                {showEdit && (
                  <label className="inline-flex items-center gap-1.5 text-ink/70">
                    <span>Өөр код:</span>
                    <select
                      value={r.code}
                      onChange={(e) => changeCode(i, e.target.value)}
                      className="tabular max-w-[260px] truncate rounded-lg border border-ink/20 bg-white px-2 py-1 text-sm focus:border-brand focus:outline-2 focus:outline-brand/25"
                    >
                      {r.result.candidates.map((c) => (
                        <option key={c.hs6} value={c.hs6}>
                          {formatCode(c.hs6)} — {leafText(c.text_mn || c.text).slice(0, 50)}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {!showEdit ? null : r.state === "senior" ? (
                  <button
                    type="button"
                    onClick={() => setRow(i, (row) => ({ ...row, state: "check" }))}
                    className="text-ink/65 underline-offset-4 hover:underline"
                  >
                    Буцаах
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setRow(i, (row) => ({ ...row, state: "senior" }))}
                    className="text-ink/65 underline-offset-4 hover:underline"
                  >
                    Ахлахад илгээх
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setOpen((prev) => ({ ...prev, [i]: !prev[i] }))}
                  aria-expanded={isOpen}
                  className="ml-auto inline-flex items-center gap-0.5 font-semibold text-brand hover:underline"
                >
                  Яагаад?
                  <ChevronIcon className={`size-3.5 transition-transform ${isOpen ? "rotate-180" : ""}`} />
                </button>
              </div>

              {isOpen && <Why row={r} />}
            </li>
          );
        })}
        {shown.length === 0 && <li className="px-4 py-8 text-center text-ink/60">Тохирох бараа алга.</li>}
      </ul>

      {!streaming && (
        <div className="flex flex-wrap items-center gap-3 border-t border-ink/10 pt-4">
          <p className="text-sm text-ink/65">
            {check > 0 ? `${check} бараа шийдээгүй байна. Татсан файлд «Шалгах» гэж тэмдэглэгдэнэ.` : saveNote ?? "Файлыг Excel-ээр нээгээд кодуудыг мэдүүлэгтээ хуулна."}
          </p>
          <button type="button" onClick={copyCodes} className="ml-auto inline-flex items-center gap-1.5 text-sm text-ink/70 hover:text-ink">
            <CopyIcon className="size-3.5" />
            {copied ? "Хуулсан ✓" : "Кодуудыг хуулах"}
          </button>
          <button type="button" onClick={exportExcel} className={`${pill} bg-brand text-white hover:bg-brand-strong`}>
            Excel татах
          </button>
        </div>
      )}
    </section>
  );
}

function Why({ row }: { row: Row }) {
  const r = row.result;
  const cand = r.candidates.find((c) => c.hs6 === row.code);
  const path = codePath(row.code, cand?.text_mn || cand?.text || r.code_text);
  const nats = natsFor(r, row.code);
  return (
    <div className="ml-10 flex flex-col gap-2 rounded-xl bg-ink/[0.03] p-3 text-sm text-ink/80">
      <p>{row.edited ? `Та AI-ийн санал болгосон ${formatCode(r.code)} кодыг сольсон.` : r.reason}</p>
      <p className="text-xs text-ink/60">{path.map((s) => `${s.level} ${s.code}: ${s.text}`).join(" › ")}</p>
      <p className="text-xs text-ink/60">
        {r.gir_rule && `Ангиллын дүрэм: ${r.gir_rule}`}
        {r.confidence != null && ` · AI-ийн итгэл ${Math.round(r.confidence * 100)}%`}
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
