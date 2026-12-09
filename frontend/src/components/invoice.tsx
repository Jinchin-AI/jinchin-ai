"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { ApiError, classify, classifyChunked, MAX_LINES, type AgentStep, type ClassifyResult } from "@/lib/api";
import { saveDecisions } from "@/lib/decisions";
import { codePath, formatCode, formatNatCode, gaaliUrl, leafText } from "@/lib/hs";
import { extractColumnLines, parseInvoiceFile, type ParsedSheet } from "@/lib/spreadsheet";
import { ConfidenceBadge } from "./confidence-badge";
import { AlertIcon, CheckIcon, ChevronIcon, CopyIcon, UploadIcon } from "./icons";

const SAMPLE = `Men's cotton knit T-shirt, short sleeve
Laptop computer 15.6", 1.8 kg
Portland cement, grey, 50 kg bags
Front brake pads for passenger cars
Stainless steel kitchen sink, single bowl
LED light bulbs, E27, 9W`;

const SAMPLE_CSV = [
  ["No", "Supplier", "Product Description", "Qty", "Unit Price USD", "Total USD"].join(","),
  ["1", "Demo Textile Co.", '"Men\'s 100% cotton knitted T-shirt, short sleeve"', "500", "4.50", "2250"].join(","),
  ["2", "Demo Tech Ltd.", '"Laptop computer 15.6 inch, 1.8 kg"', "20", "620.00", "12400"].join(","),
  ["3", "Demo Materials", '"Портланд цемент, саарал, 50 кг уут"', "400", "7.20", "2880"].join(","),
  ["4", "Demo Auto Parts", '"Front ceramic brake pads for passenger cars"', "120", "18.00", "2160"].join(","),
  ["5", "Demo Kitchen", '"Stainless steel kitchen sink, single bowl"', "35", "42.00", "1470"].join(","),
  ["6", "Demo Lighting", '"LED light bulbs, E27 base, 9W warm white"', "1000", "1.10", "1100"].join(","),
  ["7", "Demo Electronics", '"Ухаалаг гар утас, 5G, 256GB"', "40", "310.00", "12400"].join(","),
  ["8", "Demo Toys", '"Хүүхдийн хуванцар тоглоом машин"', "300", "3.40", "1020"].join(","),
].join("\n");

type Choice = "accepted" | "review";
type Filter = "all" | "review" | "accepted";
type Row = { result: ClassifyResult; code: string; choice: Choice };

type State =
  | { status: "idle" }
  | { status: "loading"; done: number; total: number }
  | { status: "done"; rows: Row[]; ms: number; stopped?: boolean }
  | { status: "error"; message: string };

type Save =
  | { state: "idle" }
  | { state: "saving" }
  | { state: "saved"; accepted: number; review: number }
  | { state: "error"; message: string };

type UploadInfo = {
  sheet: ParsedSheet;
  column: number;
  skipHeader: boolean;
};

const pill =
  "rounded-full px-[22px] py-[11px] text-sm font-semibold transition-colors outline-offset-2 focus-visible:outline-2 focus-visible:outline-brand disabled:cursor-not-allowed disabled:opacity-50";

function lines(text: string): string[] {
  return text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
}

const TOOL_LABEL: Record<string, string> = {
  translate: "Орчуулга",
  search_btkus: "БТКУС хайлт",
  gaali_notes: "gaali.mn тайлбар",
  re_search: "Дахин хайлт",
  gir_decide: "GIR шийдвэр",
};

function formatStep(step: AgentStep): { tool?: string; summary: string } {
  return typeof step === "string" ? { summary: step } : step;
}

function toRows(results: ClassifyResult[]): Row[] {
  return results.map((result) => ({
    result,
    code: result.code,
    choice: result.needs_review ? "review" : "accepted",
  }));
}

function downloadSampleCsv() {
  const url = URL.createObjectURL(new Blob(["\uFEFF" + SAMPLE_CSV], { type: "text/csv;charset=utf-8" }));
  const a = Object.assign(document.createElement("a"), { href: url, download: "jinchin-sample-invoice.csv" });
  a.click();
  URL.revokeObjectURL(url);
}

export function Invoice() {
  const [text, setText] = useState("");
  const [upload, setUpload] = useState<UploadInfo | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [state, setState] = useState<State>({ status: "idle" });
  const [save, setSave] = useState<Save>({ state: "idle" });
  const fileRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  const items = lines(text);
  const tooMany = items.length > MAX_LINES;

  async function handleFile(file: File | undefined) {
    if (!file) return;
    setUploadError(null);
    try {
      const sheet = await parseInvoiceFile(file);
      const col = sheet.defaultColumn;
      const skip = sheet.defaultSkipHeader;
      const extracted = extractColumnLines(sheet, col, skip);
      if (extracted.length === 0) {
        setUploadError("Сонгосон баганад барааны тайлбар олдсонгүй.");
        return;
      }
      setUpload({ sheet, column: col, skipHeader: skip });
      setText(extracted.join("\n"));
      setState({ status: "idle" });
      setSave({ state: "idle" });
    } catch (e) {
      setUploadError(e instanceof Error ? e.message : "Файлыг уншиж чадсангүй.");
    }
  }

  function updateUploadSelection(column: number, skipHeader: boolean) {
    if (!upload) return;
    const extracted = extractColumnLines(upload.sheet, column, skipHeader);
    setUpload({ ...upload, column, skipHeader });
    setText(extracted.join("\n"));
    setState({ status: "idle" });
    setSave({ state: "idle" });
  }

  async function run() {
    if (items.length === 0 || tooMany) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setSave({ state: "idle" });
    setState({ status: "loading", done: 0, total: items.length });
    const t = performance.now();
    let partial: ClassifyResult[] = [];
    try {
      const results = await classifyChunked(items, {
        k: 15,
        chunkSize: 25,
        signal: controller.signal,
        onProgress: (done, total, soFar) => {
          partial = soFar;
          setState({ status: "loading", done, total });
        },
      });
      setState({
        status: "done",
        ms: Math.round(performance.now() - t),
        rows: toRows(results),
        stopped: controller.signal.aborted,
      });
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") {
        if (partial.length > 0) {
          setState({
            status: "done",
            ms: Math.round(performance.now() - t),
            rows: toRows(partial),
            stopped: true,
          });
        } else {
          setState({ status: "idle" });
        }
        return;
      }
      setState({ status: "error", message: e instanceof ApiError || e instanceof Error ? e.message : String(e) });
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
    }
  }

  function stopRun() {
    abortRef.current?.abort();
  }

  function update(i: number, patch: Partial<Row>) {
    if (state.status !== "done") return;
    setSave({ state: "idle" });
    setState({ ...state, rows: state.rows.map((r, j) => (j === i ? { ...r, ...patch } : r)) });
  }

  async function clarifyRow(i: number, answer: string) {
    if (state.status !== "done") return;
    const target = state.rows[i];
    const next = await classify(`${target.result.description} (${answer})`, 15);
    setSave({ state: "idle" });
    setState((prev) => {
      if (prev.status !== "done") return prev;
      return {
        ...prev,
        rows: prev.rows.map((r, j) =>
          j === i
            ? { result: next, code: next.code, choice: next.needs_review ? "review" : "accepted" }
            : r,
        ),
      };
    });
  }

  function setAll(choice: Choice) {
    if (state.status !== "done") return;
    setSave({ state: "idle" });
    setState({ ...state, rows: state.rows.map((r) => ({ ...r, choice })) });
  }

  async function saveAll(rows: Row[]) {
    setSave({ state: "saving" });
    try {
      await saveDecisions(
        rows.map((r) => ({
          description: r.result.description,
          suggested_code: r.result.code,
          chosen_code: r.code,
          status: r.choice,
          candidates: r.result.candidates,
        })),
      );
      setSave({
        state: "saved",
        accepted: rows.filter((r) => r.choice === "accepted").length,
        review: rows.filter((r) => r.choice === "review").length,
      });
    } catch (e) {
      setSave({ state: "error", message: e instanceof Error ? e.message : String(e) });
    }
  }

  function clearAll() {
    abortRef.current?.abort();
    setText("");
    setUpload(null);
    setUploadError(null);
    setState({ status: "idle" });
    setSave({ state: "idle" });
    if (fileRef.current) fileRef.current.value = "";
  }

  return (
    <div className="flex w-full max-w-[1040px] flex-col gap-5">
      <div className="flex flex-col gap-1 text-center">
        <h1 className="text-[32px] font-bold">Нэхэмжлэх</h1>
        <p className="text-[15px] text-ink/70">
          Бүтэн нэхэмжлэх, барааны жагсаалтыг Excel (<code className="text-xs">.xlsx</code>), CSV-ээр оруулах эсвэл хуулж тавина.
        </p>
      </div>

      <div className="flex flex-col gap-3 rounded-3xl bg-ink/[0.03] p-4 md:p-6">
        {/* Dropzone for Excel / CSV / TXT */}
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
          className={`flex flex-wrap items-center gap-3 rounded-2xl border border-dashed px-4 py-3 text-sm transition-colors ${
            dragging ? "border-brand bg-brand/[0.06]" : "border-ink/20 bg-white"
          }`}
        >
          <input
            ref={fileRef}
            type="file"
            accept=".xlsx,.csv,.tsv,.txt"
            className="sr-only"
            id="invoice-file"
            onChange={(e) => handleFile(e.target.files?.[0])}
          />
          <UploadIcon className="size-4 shrink-0 text-brand" />
          <div className="min-w-0 flex-1">
            {upload ? (
              <p className="truncate font-medium">
                {upload.sheet.fileName}
                <span className="ml-2 font-normal text-ink/60">
                  · зөвхөн «{upload.sheet.columns[upload.column]?.label}» багана
                  {upload.sheet.columns.length > 1 && ` (бусад ${upload.sheet.columns.length - 1} багана илгээгдэхгүй)`}
                </span>
              </p>
            ) : (
              <p className="text-ink/75">
                Excel (<code className="text-xs">.xlsx</code>) эсвэл <code className="text-xs">.csv</code> нэхэмжлэх чирж
                оруулах — үнэ, компанийн баганууд хөтөч дээр үлдэнэ.
              </p>
            )}
          </div>
          <label
            htmlFor="invoice-file"
            className="cursor-pointer rounded-full border border-ink/20 bg-white px-3.5 py-1.5 text-xs font-semibold hover:bg-ink/5"
          >
            {upload ? "Өөр файл" : "Файл сонгох"}
          </label>
        </div>

        {/* Column picker when multi-column spreadsheet uploaded */}
        {upload && upload.sheet.columns.length > 1 && (
          <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-white px-4 py-2.5 text-xs text-ink/75">
            <label htmlFor="desc-col" className="font-medium text-ink">
              Тайлбарын багана:
            </label>
            <select
              id="desc-col"
              value={upload.column}
              onChange={(e) => updateUploadSelection(Number(e.target.value), upload.skipHeader)}
              className="max-w-[260px] truncate rounded-lg border border-ink/20 bg-white px-2.5 py-1 text-xs font-semibold text-ink focus:border-brand focus:outline-2 focus:outline-brand/25"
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
                onChange={(e) => updateUploadSelection(upload.column, e.target.checked)}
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

        <label htmlFor="lines" className="sr-only">
          Барааны мөрүүд
        </label>
        <textarea
          id="lines"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && items.length > 0 && !tooMany && state.status !== "loading") {
              e.preventDefault();
              run();
            }
          }}
          rows={7}
          spellCheck={false}
          placeholder={"Барааны тайлбар нэг мөрөнд нэг\nжишээ нь: Portland cement, grey, 50 kg bags"}
          className="w-full resize-y rounded-2xl border border-ink/20 bg-white px-4 py-3 text-[15px] leading-6 placeholder:text-ink/45 focus:border-brand focus:outline-2 focus:outline-brand/25"
        />
        <div className="flex flex-wrap items-center gap-3">
          <span className={`tabular text-sm ${tooMany ? "font-semibold text-warn" : "text-ink/70"}`}>
            {items.length} / {MAX_LINES} мөр
            {tooMany && ` — нэг удаад ${MAX_LINES} хүртэл`}
          </span>
          {!text && (
            <>
              <button
                type="button"
                onClick={() => setText(SAMPLE)}
                className="text-sm font-semibold text-brand underline-offset-4 hover:underline"
              >
                Жишээ оруулах
              </button>
              <button
                type="button"
                onClick={downloadSampleCsv}
                className="text-sm text-ink/70 underline-offset-4 hover:text-ink hover:underline"
              >
                Жишээ CSV татах
              </button>
            </>
          )}
          {text && (
            <button
              type="button"
              onClick={clearAll}
              className="text-sm text-ink/70 underline-offset-4 hover:underline"
            >
              Цэвэрлэх
            </button>
          )}
          <button
            type="button"
            onClick={run}
            disabled={items.length === 0 || tooMany || state.status === "loading"}
            title="Ctrl+Enter"
            className={`${pill} ml-auto bg-brand text-white hover:bg-brand-strong`}
          >
            {state.status === "loading" ? "Хайж байна…" : "Код олох"}
          </button>
        </div>
      </div>

      <div aria-live="polite" className="contents">
        {state.status === "loading" && (
          <div role="status" className="flex flex-col gap-3 rounded-3xl bg-ink/[0.03] p-6">
            <div className="flex flex-wrap items-center gap-3 text-sm font-medium text-ink/75">
              <span>
                {state.done > 0
                  ? `${state.done} / ${state.total} мөрийн кодыг боловсрууллаа…`
                  : `${state.total} мөрийн кодыг хайж байна…`}
              </span>
              <span className="tabular ml-auto text-xs text-ink/60">
                {Math.round((state.done / Math.max(state.total, 1)) * 100)}%
              </span>
              <button
                type="button"
                onClick={stopRun}
                className="rounded-full border border-ink/20 bg-white px-3 py-1 text-xs font-semibold text-ink/75 hover:bg-ink/5"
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
            {Array.from({ length: Math.min(state.total, 4) }, (_, i) => (
              <div key={i} className="h-11 animate-pulse rounded-xl bg-white" />
            ))}
          </div>
        )}

        {state.status === "error" && (
          <div role="alert" className="flex items-center gap-2 rounded-3xl bg-warn/[0.06] p-6 text-[15px]">
            <AlertIcon className="size-4 text-warn" />
            <span className="font-semibold text-warn">Код олж чадсангүй.</span> {state.message}
          </div>
        )}

        {state.status === "done" && (
          <Results
            rows={state.rows}
            ms={state.ms}
            stopped={state.stopped}
            save={save}
            onUpdate={update}
            onClarify={clarifyRow}
            onSetAll={setAll}
            onSave={saveAll}
          />
        )}
      </div>
    </div>
  );
}

function Results({
  rows,
  ms,
  stopped,
  save,
  onUpdate,
  onClarify,
  onSetAll,
  onSave,
}: {
  rows: Row[];
  ms: number;
  stopped?: boolean;
  save: Save;
  onUpdate: (i: number, patch: Partial<Row>) => void;
  onClarify: (i: number, answer: string) => Promise<void>;
  onSetAll: (choice: Choice) => void;
  onSave: (rows: Row[]) => void;
}) {
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [copiedCodes, setCopiedCodes] = useState(false);
  const [expanded, setExpanded] = useState<Record<number, boolean>>({});
  const [clarifyText, setClarifyText] = useState<Record<number, string>>({});
  const [clarifying, setClarifying] = useState<number | null>(null);

  const accepted = rows.filter((r) => r.choice === "accepted").length;
  const review = rows.length - accepted;
  const changedCount = rows.filter((r) => r.code !== r.result.code).length;
  const locked = save.state === "saving" || save.state === "saved";

  const needle = query.trim().toLowerCase();
  const indexed = rows
    .map((row, index) => ({ row, index }))
    .filter(
      ({ row }) =>
        (filter === "all" || row.choice === filter) &&
        (!needle ||
          row.result.description.toLowerCase().includes(needle) ||
          row.code.startsWith(needle.replace(".", ""))),
    );

  function toggleRow(i: number) {
    setExpanded((prev) => ({ ...prev, [i]: !prev[i] }));
  }

  async function copyCodesColumn() {
    const col = rows.map((r) => r.code).join("\n");
    try {
      await navigator.clipboard.writeText(col);
      setCopiedCodes(true);
      setTimeout(() => setCopiedCodes(false), 1800);
    } catch {
      // Clipboard unavailable in restricted contexts
    }
  }

  async function submitClarify(i: number, override?: string) {
    const ans = (override ?? clarifyText[i] ?? "").trim();
    if (!ans || clarifying !== null) return;
    setClarifying(i);
    try {
      await onClarify(i, ans);
      setClarifyText((prev) => ({ ...prev, [i]: "" }));
    } finally {
      setClarifying(null);
    }
  }

  function downloadCsv() {
    // Quote every field; prefix cells Excel would run as a formula (=, +, -, @).
    const esc = (v: string) => `"${(/^[=+\-@]/.test(v) ? `'${v}` : v).replaceAll('"', '""')}"`;
    const csv = [
      ["#", "description", "btkus6", "ai_btkus6", "decision", "confidence", "gir_rule", "reason"].join(","),
      ...rows.map((r, i) =>
        [
          i + 1,
          esc(r.result.description),
          r.code,
          r.result.code,
          r.choice === "accepted" ? "accepted" : "review",
          r.result.confidence != null ? r.result.confidence.toFixed(2) : "",
          esc(r.result.gir_rule ?? ""),
          esc(r.result.reason ?? ""),
        ].join(","),
      ),
    ].join("\n");
    const url = URL.createObjectURL(new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: "jinchin-invoice.csv" });
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <section aria-label="Нэхэмжлэхийн үр дүн" className="flex flex-col gap-4 rounded-3xl bg-ink/[0.03] p-4 md:p-6">
      {/* Summary stat cards */}
      <dl className="grid grid-cols-2 gap-2.5 md:grid-cols-4">
        <div className="flex flex-col gap-0.5 rounded-2xl bg-white px-4 py-2.5">
          <dt className="text-xs text-ink/65">Нийт мөр</dt>
          <dd className="tabular text-xl font-bold">
            {rows.length}
            <span className="ml-1.5 text-xs font-normal text-ink/55">{(ms / 1000).toFixed(1)} сек</span>
          </dd>
        </div>
        <div className="flex flex-col gap-0.5 rounded-2xl bg-white px-4 py-2.5">
          <dt className="text-xs text-ink/65">Батлах</dt>
          <dd className="tabular text-xl font-bold text-brand">{accepted}</dd>
        </div>
        <div className="flex flex-col gap-0.5 rounded-2xl bg-white px-4 py-2.5">
          <dt className="text-xs text-ink/65">Шалгах</dt>
          <dd className="tabular text-xl font-bold text-warn">{review}</dd>
        </div>
        <div className="flex flex-col gap-0.5 rounded-2xl bg-white px-4 py-2.5">
          <dt className="text-xs text-ink/65">Зассан код</dt>
          <dd className="tabular text-xl font-bold">{changedCount}</dd>
        </div>
      </dl>

      {stopped && (
        <p className="text-xs text-warn">
          Зогсоосон тул зөвхөн боловсруулж амжсан {rows.length} мөрийг харуулж байна.
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2.5">
        {/* Triage filters */}
        <div role="radiogroup" aria-label="Мөрүүдийг шүүх" className="flex flex-wrap gap-1">
          {(
            [
              { id: "all", label: `Бүгд (${rows.length})` },
              { id: "review", label: `Шалгах (${review})` },
              { id: "accepted", label: `Батлах (${accepted})` },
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
          Үр дүнгээс хайх
        </label>
        <input
          id="inv-search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Тайлбар эсвэл код шүүх…"
          className="w-full rounded-full border border-ink/20 bg-white px-3.5 py-1.5 text-xs placeholder:text-ink/45 focus:border-brand focus:outline-2 focus:outline-brand/25 sm:w-52"
        />

        <div className="ml-auto flex flex-wrap items-center gap-2 text-xs">
          <span className="text-ink/70">Бүгдийг:</span>
          <button
            type="button"
            disabled={locked}
            onClick={() => onSetAll("accepted")}
            className="rounded-full border border-ink/20 bg-white px-3 py-1.5 font-semibold hover:bg-ink/5 disabled:opacity-50"
          >
            Батлах
          </button>
          <button
            type="button"
            disabled={locked}
            onClick={() => onSetAll("review")}
            className="rounded-full border border-ink/20 bg-white px-3 py-1.5 font-semibold hover:bg-ink/5 disabled:opacity-50"
          >
            Хянуулах
          </button>
        </div>
      </div>

      <div className="rounded-2xl bg-white md:overflow-x-auto">
        <table className="w-full text-left text-sm md:min-w-[820px]">
          <thead className="hidden text-xs text-ink/70 md:table-header-group">
            <tr className="border-b border-ink/10">
              <th scope="col" className="w-10 px-4 py-3 font-medium">#</th>
              <th scope="col" className="px-4 py-3 font-medium">Тайлбар ба үндэслэл</th>
              <th scope="col" className="w-[300px] px-4 py-3 font-medium">Код</th>
              <th scope="col" className="w-[200px] px-4 py-3 font-medium">Шийдвэр</th>
            </tr>
          </thead>
          <tbody>
            {indexed.map(({ row: r, index: i }) => {
              const changed = r.code !== r.result.code;
              const isOpen = !!expanded[i] || !!r.result.clarifying_question;
              const chosenCand = r.result.candidates.find((c) => c.hs6 === r.code);
              const chosenText = chosenCand?.text_mn || chosenCand?.text || r.result.code_text_mn || r.result.code_text;
              const natCodes = chosenCand?.nat_codes ?? r.result.nat_codes ?? [];

              return (
                <tr
                  key={i}
                  className="grid grid-cols-[2rem_1fr] border-b border-ink/10 py-2 align-top last:border-b-0 md:table-row md:py-0"
                >
                  <td className="tabular row-span-3 py-2 pl-4 text-ink/50 md:table-cell md:px-4 md:py-3">{i + 1}</td>
                  <td className="px-4 py-1.5 md:py-3">
                    <p className="font-medium">{r.result.description}</p>
                    {!isOpen && r.result.decided_by === "agent" && !changed && (
                      <p className="mt-1 line-clamp-2 text-xs text-ink/70">{r.result.reason}</p>
                    )}
                    <div className="mt-1.5 flex flex-wrap items-center gap-2">
                      <ConfidenceBadge confidence={r.result.confidence} needsReview={r.result.needs_review} />
                      {r.result.gir_rule && (
                        <span className="rounded-full bg-ink/[0.06] px-2 py-0.5 text-xs font-medium text-ink/75">
                          {r.result.gir_rule}
                        </span>
                      )}
                      {changed && (
                        <span className="text-xs text-ink/60">AI санал: {formatCode(r.result.code)}</span>
                      )}
                      <button
                        type="button"
                        onClick={() => toggleRow(i)}
                        aria-expanded={isOpen}
                        className="inline-flex items-center gap-0.5 text-xs font-semibold text-brand hover:underline"
                      >
                        Шалтгаан
                        <ChevronIcon className={`size-3.5 transition-transform ${isOpen ? "rotate-180" : ""}`} />
                      </button>
                    </div>

                    {isOpen && (
                      <div className="mt-2.5 flex flex-col gap-2 rounded-xl bg-ink/[0.03] p-3 text-xs text-ink/80">
                        <p>{changed ? "Зуучлагч нэр дэвшигчдээс гараар сонгосон." : r.result.reason}</p>
                        <p className="text-ink/60">
                          {codePath(r.code, chosenText)
                            .map((s) => `${s.level} ${s.code}: ${s.text}`)
                            .join(" › ")}
                        </p>
                        {natCodes.length > 0 && (
                          <div className="flex flex-wrap items-center gap-1.5 border-t border-ink/10 pt-1.5">
                            <span className="text-ink/60">gaali.mn 8 орон:</span>
                            {natCodes.slice(0, 4).map((n) => (
                              <a
                                key={n.code}
                                href={gaaliUrl(n.gaali_id)}
                                target="_blank"
                                rel="noreferrer"
                                title={n.mn || n.en}
                                className="tabular rounded-full bg-white px-2 py-0.5 font-semibold text-brand hover:underline"
                              >
                                {formatNatCode(n.code)}
                              </a>
                            ))}
                          </div>
                        )}
                        {r.result.steps && r.result.steps.length > 0 && (
                          <ol className="flex flex-col gap-1 border-t border-ink/10 pt-1.5 text-ink/75">
                            {r.result.steps.map((raw, sIdx) => {
                              const s = formatStep(raw);
                              return (
                                <li key={sIdx}>
                                  <span className="tabular mr-1 text-ink/45">{sIdx + 1}.</span>
                                  {s.tool && (
                                    <span
                                      className={`mr-1.5 rounded-full px-1.5 py-0.5 text-[11px] font-semibold ${
                                        s.tool === "re_search" ? "bg-warn/15 text-warn" : "bg-brand/10 text-brand"
                                      }`}
                                    >
                                      {TOOL_LABEL[s.tool] ?? s.tool}
                                    </span>
                                  )}
                                  {s.summary}
                                </li>
                              );
                            })}
                          </ol>
                        )}
                        {!locked && r.result.clarifying_question && (
                          <div className="flex flex-col gap-2 rounded-lg bg-warn/[0.08] p-2.5">
                            <p className="font-semibold text-warn">Тодруулга: {r.result.clarifying_question}</p>
                            {r.result.quick_replies && r.result.quick_replies.length > 0 && (
                              <div className="flex flex-wrap gap-1.5">
                                {r.result.quick_replies.map((opt) => (
                                  <button
                                    key={opt}
                                    type="button"
                                    disabled={clarifying !== null}
                                    onClick={() => submitClarify(i, opt)}
                                    className="rounded-full border border-brand/30 bg-white px-2.5 py-0.5 text-xs font-semibold text-brand hover:bg-brand hover:text-white disabled:opacity-50"
                                  >
                                    {opt}
                                  </button>
                                ))}
                              </div>
                            )}
                            <div className="flex gap-1.5">
                              <input
                                value={clarifyText[i] ?? ""}
                                onChange={(e) => setClarifyText((prev) => ({ ...prev, [i]: e.target.value }))}
                                placeholder="Нэмэлт мэдээлэл бичих…"
                                disabled={clarifying === i}
                                className="min-w-0 flex-1 rounded-full border border-ink/20 bg-white px-2.5 py-1 text-xs focus:border-brand focus:outline-2 focus:outline-brand/25"
                              />
                              <button
                                type="button"
                                disabled={!(clarifyText[i] ?? "").trim() || clarifying !== null}
                                onClick={() => submitClarify(i)}
                                className="rounded-full bg-brand px-3 py-1 text-xs font-semibold text-white hover:bg-brand-strong disabled:opacity-50"
                              >
                                {clarifying === i ? "…" : "Дахин ангилах"}
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </td>
                  <td className="min-w-0 px-4 py-1.5 md:py-3">
                    <label className="sr-only" htmlFor={`code-${i}`}>
                      {i + 1}-р мөрийн код
                    </label>
                    <select
                      id={`code-${i}`}
                      value={r.code}
                      disabled={locked}
                      onChange={(e) => onUpdate(i, { code: e.target.value })}
                      className="tabular w-full min-w-0 truncate rounded-lg border border-ink/20 bg-white px-2 py-1.5 font-semibold focus:border-brand focus:outline-2 focus:outline-brand/25 disabled:opacity-60"
                    >
                      {r.result.candidates.map((c) => (
                        <option key={c.hs6} value={c.hs6}>
                          {formatCode(c.hs6)} — {leafText(c.text_mn || c.text).slice(0, 60)}
                        </option>
                      ))}
                    </select>
                    <p className="mt-1 line-clamp-2 text-xs text-ink/60">{leafText(chosenText)}</p>
                  </td>
                  <td className="px-4 py-1.5 md:py-3">
                    <div
                      role="radiogroup"
                      aria-label={`${i + 1}-р мөрийн шийдвэр`}
                      className="inline-flex rounded-full border border-ink/20 p-0.5"
                    >
                      {(["accepted", "review"] as const).map((c) => (
                        <button
                          key={c}
                          type="button"
                          role="radio"
                          aria-checked={r.choice === c}
                          disabled={locked}
                          onClick={() => onUpdate(i, { choice: c })}
                          className={`rounded-full px-3 py-1 text-[13px] font-semibold disabled:cursor-not-allowed ${
                            r.choice === c
                              ? c === "accepted"
                                ? "bg-brand text-white"
                                : "bg-warn/15 text-warn"
                              : "text-ink/60 hover:text-ink"
                          }`}
                        >
                          {c === "accepted" ? "Батлах" : "Хянуулах"}
                        </button>
                      ))}
                    </div>
                  </td>
                </tr>
              );
            })}
            {indexed.length === 0 && (
              <tr>
                <td colSpan={4} className="px-4 py-8 text-center text-ink/60">
                  Энэ шүүлтэд тохирох мөр алга.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {save.state === "saved" ? (
        <div role="status" className="flex flex-wrap items-center gap-2 rounded-2xl bg-brand/10 px-4 py-3 text-sm text-brand">
          <CheckIcon className="size-4" />
          <span className="font-semibold">
            Хадгалагдлаа: {save.accepted} батлагдсан, {save.review} хянах дараалалд.
          </span>
          <Link href="/queue" className="text-ink/70 underline underline-offset-4 hover:text-ink">
            Дараалал
          </Link>
          <Link href="/history" className="text-ink/70 underline underline-offset-4 hover:text-ink">
            Түүх
          </Link>
          <button type="button" onClick={copyCodesColumn} className="ml-auto font-semibold text-ink underline-offset-4 hover:underline">
            {copiedCodes ? "Хуулсан ✓" : "Кодууд хуулах"}
          </button>
          <button type="button" onClick={downloadCsv} className="font-semibold text-ink underline-offset-4 hover:underline">
            CSV татах
          </button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2.5">
          {save.state === "error" && (
            <p role="alert" className="flex items-center gap-2 text-sm text-warn">
              <AlertIcon className="size-4" /> Хадгалж чадсангүй. <span className="text-ink/75">{save.message}</span>
            </p>
          )}
          <button
            type="button"
            onClick={copyCodesColumn}
            className={`${pill} ml-auto inline-flex items-center gap-1.5 border border-ink/20 bg-white hover:bg-ink/5`}
          >
            <CopyIcon className="size-3.5" />
            {copiedCodes ? "Хуулсан ✓" : "Кодууд хуулах"}
          </button>
          <button type="button" onClick={downloadCsv} className={`${pill} border border-ink/20 bg-white hover:bg-ink/5`}>
            CSV татах
          </button>
          <button
            type="button"
            onClick={() => onSave(rows)}
            disabled={save.state === "saving"}
            className={`${pill} bg-brand text-white hover:bg-brand-strong`}
          >
            {save.state === "saving" ? "Хадгалж байна…" : `Хадгалах (${accepted} батлах · ${review} хянуулах)`}
          </button>
        </div>
      )}
    </section>
  );
}
