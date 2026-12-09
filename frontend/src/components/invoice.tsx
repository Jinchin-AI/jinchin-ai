"use client";

import { useRef, useState } from "react";
import { ApiError, classify, classifyChunked, MAX_LINES, type AgentStep, type ClassifyResult, type NatCode } from "@/lib/api";
import { loadMemory, memoryKey, saveDecisions } from "@/lib/decisions";
import { codePath, formatCode, formatNatCode, gaaliUrl, leafText } from "@/lib/hs";
import { extractColumnLines, parseInvoiceFile, type ParsedSheet } from "@/lib/spreadsheet";
import { AgentStages } from "./agent-stages";
import { AlertIcon, ArrowIcon, CheckIcon, ChevronIcon, CopyIcon, UploadIcon } from "./icons";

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

const CHUNK = 6; // backend/agent.py runs 6 rows in parallel per request
type Filter = "all" | "check" | "ready";
type Row = {
  result: ClassifyResult;
  source: string;
  fromMemory?: boolean;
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

function searchTop(result: ClassifyResult): string | undefined {
  return result.search_top ?? result.candidates[0]?.hs6;
}

function newRow(result: ClassifyResult, source = result.description, memory?: Map<string, string>, clarified = false): Row {
  const remembered = memory?.get(memoryKey(source));
  if (remembered && result.candidates.some((c) => c.hs6 === remembered)) {
    const nats = natsFor(result, remembered);
    const nat = nats.length === 1 ? nats[0].code : null;
    return { result, source, fromMemory: true, code: remembered, nat, state: nat || nats.length === 0 ? "ready" : "check", edited: false };
  }
  const nats = natsFor(result, result.code);
  const nat = nats.length === 1 ? nats[0].code : null;
  // Green only when the agent is very sure and agrees with the search's own first pick (86-98% correct in
  // outputs/agent_results tests). After the clerk answers a question, the agent's normal rule is enough.
  const agent = result.decided_by === "agent" && !result.needs_review;
  const sure = clarified || ((result.confidence ?? 0) >= 0.9 && result.code === searchTop(result));
  return { result, source, code: result.code, nat, state: agent && sure && (nat || nats.length === 0) ? "ready" : "check", edited: false };
}

/** Why a row needs the clerk, in plain words. */
function checkReason(row: Row): string {
  if (row.state !== "check") return "";
  if (row.result.clarifying_question && !row.edited) return row.result.clarifying_question;
  if (natsFor(row.result, row.code).length > 1 && !row.nat)
    return "Энэ ангилалд 8 оронтой хэд хэдэн дэд код байна. Тохирохыг нь сонгоно уу.";
  if (row.result.decided_by !== "agent") return "Кодыг нягталж баталгаажуулна уу.";
  if (disagreement(row)) return "AI болон хайлт өөр код санал болгосон. Аль нь зөвийг сонгоно уу.";
  return "Кодыг шалгаад таарч байвал «Зөв» дарна уу, эсвэл доороос өөр код сонгоно уу.";
}

/** The agent picked a different code than the search's own first pick. */
function disagreement(row: Row): string | null {
  const top = searchTop(row.result);
  if (row.edited || row.fromMemory || row.state !== "check" || !top || top === row.code) return null;
  return row.result.candidates.some((c) => c.hs6 === top) ? top : null;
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
    // Codes the clerk approved before; without Supabase the memory is simply empty.
    const memory = await loadMemory().catch(() => new Map<string, string>());
    // Append new rows only, so edits made while the rest is still streaming are kept.
    const merge = (prev: State, results: ClassifyResult[]): Row[] => {
      const kept = prev.status === "loading" || prev.status === "done" ? prev.rows : [];
      return [...kept, ...results.slice(kept.length).map((r, j) => newRow(r, items[kept.length + j] ?? r.description, memory))];
    };
    try {
      const results = await classifyChunked(items, {
        k: 15,
        chunkSize: CHUNK,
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
    const next = await classify(`${prevRow.source} (${answer})`, 15);
    setRow(i, () => ({ ...newRow(next, prevRow.source, undefined, true), clarified: { answer, prevCode } }));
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
                <p className="text-[16px] font-semibold">Нэхэмжлэхээ энд чирж оруулна уу (Excel, CSV)</p>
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
                onChange={(e) => changeColumn(Number(e.target.value), upload.skipHeader)}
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
                    setText(SAMPLE);
                  }}
                  className="font-semibold text-brand underline-offset-4 hover:underline"
                >
                  Жишээ оруулах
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
          pending={state.status === "loading" ? items.slice(state.rows.length) : []}
          progress={state.status === "loading" ? { done: state.done, total: state.total } : null}
          source={upload ? upload.sheet.fileName : "Хуулж тавьсан жагсаалт"}
          stopped={state.status === "done" && state.stopped}
          warning={state.status === "done" ? state.warning : undefined}
          setRow={setRow}
          onClarify={clarifyRow}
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
        <CheckIcon className="size-3.5" /> Бэлэн
      </span>
    );
  if (state === "check")
    return (
      <span className={`${s}inline-flex items-center gap-1 rounded-full bg-warn/10 px-2.5 py-1 text-xs font-semibold text-warn`}>
        <AlertIcon className="size-3.5" /> Шалгах
      </span>
    );
  return <span className="inline-flex rounded-full bg-ink/[0.06] px-2.5 py-1 text-xs font-semibold text-ink/70">Ахлахад</span>;
}

const outline =
  "inline-flex items-center gap-1.5 rounded-full border border-ink/20 bg-paper px-3.5 py-1.5 text-sm font-semibold hover:bg-ink/5 disabled:opacity-50";
const replyChip =
  "rounded-full border border-brand/40 bg-paper px-3.5 py-1.5 text-sm font-semibold text-brand hover:bg-brand hover:text-on-brand disabled:opacity-50";

function Results({
  rows,
  pending,
  progress,
  source,
  stopped,
  warning,
  setRow,
  onClarify,
  onStop,
  onNew,
}: {
  rows: Row[];
  pending: string[];
  progress: { done: number; total: number } | null;
  source: string;
  stopped?: boolean;
  warning?: string;
  setRow: (i: number, next: (r: Row) => Row) => void;
  onClarify: (i: number, answer: string) => Promise<void>;
  onStop: () => void;
  onNew: () => void;
}) {
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<Record<number, boolean>>({});
  const [answer, setAnswer] = useState<Record<number, string>>({});
  const [busy, setBusy] = useState<{ index: number; answer: string } | null>(null);
  const [rowError, setRowError] = useState<Record<number, string>>({});
  const [copied, setCopied] = useState(false);
  const [saved, setSaved] = useState<Record<number, string>>({});
  const [saveNote, setSaveNote] = useState<string | null>(null);
  const [jump, setJump] = useState(-1);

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
    const esc = (v: string) => `"${(/^[=+\-@]/.test(v) ? `'${v}` : v).replaceAll('"', '""')}"`;
    const label: Record<RowState, string> = { ready: "Бэлэн", check: "Шалгах", senior: "Ахлахад илгээсэн" };
    const csv = [
      ["№", "Барааны тайлбар", "БТКУС код", "Кодын нэр (gaali.mn)", "Төлөв", "Тэмдэглэл"].join(","),
      ...rows.map((r, i) => {
        const name = codeName(r);
        const code = r.nat ? formatNatCode(r.nat) : `${formatCode(r.code)} (8 орон сонгоогүй)`;
        const note =
          r.state === "check"
            ? checkReason(r)
            : r.edited
              ? `Гараар зассан (AI: ${formatCode(r.result.code)})`
              : r.fromMemory
                ? "Өмнө баталсан"
                : "";
        return [i + 1, esc(r.source), esc(code), esc(name), label[r.state], esc(note)].join(",");
      }),
    ].join("\n");
    download("jinchin-btkus-kod.csv", csv);

    // Keep a history of what the clerk exported: ready -> accepted, sent to senior -> review.
    const changed = rows
      .map((r, i) => ({ r, i, sig: `${r.code}|${r.state}` }))
      .filter(({ r, i, sig }) => r.state !== "check" && saved[i] !== sig && !(r.fromMemory && !r.edited));
    if (changed.length === 0) return;
    try {
      await saveDecisions(
        changed.map(({ r }) => ({
          description: r.source,
          suggested_code: r.result.code,
          chosen_code: r.code,
          status: r.state === "senior" ? "review" : "accepted",
          candidates: r.result.candidates,
          note: r.clarified ? `Тодруулга: ${r.clarified.answer}` : null,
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

  const filters = [
    { id: "all", label: "Бүгд", n: rows.length },
    { id: "check", label: "Шалгах", n: check + senior },
    { id: "ready", label: "Бэлэн", n: ready },
  ] as const;

  return (
    <section aria-label="Үр дүн" className="flex flex-col gap-3 rounded-3xl bg-ink/[0.03] p-3 md:p-4">
      <div className="sticky top-2 z-10 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl bg-paper/95 px-4 py-3 shadow-sm backdrop-blur">
        <div className="mr-1 min-w-0">
          <p className="truncate text-sm font-semibold">{source}</p>
          <p className="text-xs text-ink/60">
            {progress ? (
              `${progress.done} / ${progress.total} бараа ангилагдлаа`
            ) : (
              <>
                {rows.length} бараа ·{" "}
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
              <button type="button" onClick={copyCodes} className={outline} title="8 оронтой кодуудыг хуулах">
                <CopyIcon className="size-3.5" />
                {copied ? "Хуулсан" : "Кодууд"}
              </button>
              <button type="button" onClick={exportExcel} className={`${pill} bg-brand py-2 text-on-brand hover:bg-brand-strong`}>
                Excel татах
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

      {(stopped || (!progress && (check > 0 || saveNote))) && (
        <p className={`px-2 text-xs ${stopped ? "text-warn" : "text-ink/65"}`}>
          {stopped
            ? warning
              ? `${rows.length} бараа ангилагдсан, үлдсэн хэсэгт алдаа гарлаа: ${warning}`
              : `Түр зогсоосон (${rows.length} бараа ангилагдсан).`
            : check > 0
              ? `${check} барааг нягтлах шаардлагатай. Баталгаажуулаагүй мөрүүд Excel-д «Шалгах» төлөвтэй гарна.`
              : saveNote}
        </p>
      )}

      <div className="overflow-hidden rounded-2xl bg-paper">
        <table className="w-full border-collapse text-left text-sm">
          <thead className="border-b border-ink/10 text-xs text-ink/60">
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
          <tbody>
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
                onConfirm={() => setRow(i, (row) => ({ ...row, state: "ready" }))}
                onNat={(code) => setRow(i, (row) => ({ ...row, nat: code, state: "ready" }))}
                onCode={(hs6) => changeCode(i, hs6)}
                onSenior={(to) => setRow(i, (row) => ({ ...row, state: to ? "senior" : "check" }))}
              />
            ))}
            {filter === "all" &&
              !needle &&
              pending.map((desc, k) => {
                // The backend works on one chunk of rows at a time; the rest wait their turn.
                const active = k < CHUNK;
                return (
                  <tr key={`p${rows.length + k}`} className="border-b border-ink/10 align-top last:border-b-0">
                    <td className="tabular px-4 py-3 text-ink/45">{rows.length + k + 1}</td>
                    <td className="px-2 py-3">
                      <p className={`text-[15px] leading-snug ${active ? "font-medium text-ink/85" : "text-ink/45"}`}>{desc}</p>
                      <div className="mt-1.5">
                        {active ? <AgentStages text={desc} /> : <span className="text-xs text-ink/40">Дараалалд</span>}
                      </div>
                    </td>
                    <td className="px-2 py-3">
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
}: {
  i: number;
  r: Row;
  open: boolean;
  onToggle: () => void;
  answer: string;
  onAnswer: (v: string) => void;
  onReply: (v: string) => void;
  busy: { index: number; answer: string } | null;
  error?: string;
  onConfirm: () => void;
  onNat: (code: string) => void;
  onCode: (hs6: string) => void;
  onSenior: (to: boolean) => void;
}) {
  const nats = natsFor(r.result, r.code);
  const askNat = r.state === "check" && nats.length > 1 && !r.nat;
  const question = r.state === "check" && !r.edited ? r.result.clarifying_question : null;
  const retried = !!r.result.steps?.some((s) => stepOf(s).tool === "re_search");
  const needsWork = r.state === "check";
  const alt = disagreement(r);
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
        <td className={`tabular px-4 py-3 text-ink/45 ${edge}`}>{i + 1}</td>
        <td className="px-2 py-3">
          <p className="text-[15px] leading-snug font-medium">{r.result.description}</p>
          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-ink/60">
            <span className="md:hidden">
              <StatusChip state={r.state} />
            </span>
            {r.state === "ready" && r.edited && <span>Гараар сонгосон</span>}
            {!r.edited && r.fromMemory && (
              <span className="rounded-full bg-brand/10 px-2 py-0.5 font-semibold text-brand">
                Өмнө баталсан{r.result.code !== r.code ? ` · AI: ${formatCode(r.result.code)}` : ""}
              </span>
            )}
            {r.state === "ready" && !r.edited && r.clarified && (
              <span>
                «{r.clarified.answer}» гэж тодруулсан
                {r.clarified.prevCode !== declCode(r) ? ` (${r.clarified.prevCode} → ${declCode(r)})` : ""}
              </span>
            )}
            {!r.edited && rule && <span className="rounded-full bg-ink/[0.05] px-2 py-0.5">{rule}</span>}
            {!r.edited && retried && <span className="rounded-full bg-ink/[0.05] px-2 py-0.5">Дахин хайж зассан</span>}
          </div>
        </td>
        <td className="px-2 py-3">
          <CodeReveal code={declCode(r)} />
          <p className="mt-0.5 line-clamp-2 text-xs text-ink/60" title={name}>
            {name}
          </p>
        </td>
        <td className="hidden px-2 py-3 md:table-cell">
          <StatusChip state={r.state} stamp />
        </td>
        <td className="px-2 py-2.5 text-right">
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
              <div className="mt-2 flex flex-wrap items-center gap-2">
                {(r.result.quick_replies ?? []).map((opt) => (
                  <button key={opt} type="button" disabled={busy !== null} onClick={() => onReply(opt)} className={replyChip}>
                    {opt}
                  </button>
                ))}
                <input
                  value={answer}
                  onChange={(e) => onAnswer(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && onReply(answer)}
                  placeholder="эсвэл өөрөө бичих…"
                  aria-label="Тодруулга бичих"
                  disabled={busy !== null}
                  className="min-w-0 flex-1 basis-[180px] rounded-full border border-ink/20 bg-paper px-3 py-1.5 text-sm focus:border-brand focus:outline-2 focus:outline-brand/25"
                />
              </div>
            )}
            {busy?.index === i && (
              <p role="status" className="mt-2 inline-flex items-center gap-2 text-xs font-medium text-brand">
                <span className="size-1.5 animate-pulse rounded-full bg-brand" aria-hidden />
                «{busy.answer}» мэдээллээр дахин ангилж байна…
              </p>
            )}
            {error && (
              <p role="alert" className="mt-2 text-xs text-warn">
                {error} Дахин оролдох эсвэл кодоо гараар сонгоно уу.
              </p>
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
            {alt && (
              <div className="mt-2 flex flex-wrap gap-2">
                {[
                  { code: r.code, who: "AI" },
                  { code: alt, who: "Хайлт" },
                ].map(({ code, who }) => {
                  const c = r.result.candidates.find((x) => x.hs6 === code);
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
                    </button>
                  );
                })}
              </div>
            )}
            <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
              {!askNat && !alt && (
                <button type="button" onClick={onConfirm} className="rounded-full bg-brand px-4 py-1.5 font-semibold text-on-brand hover:bg-brand-strong">
                  Зөв
                </button>
              )}
              <CodePicker r={r} i={i} onCode={onCode} />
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

function CodePicker({ r, i, onCode }: { r: Row; i: number; onCode: (hs6: string) => void }) {
  return (
    <label className="inline-flex items-center gap-1.5 text-ink/70">
      <span>Өөр код:</span>
      <select
        aria-label={`${i + 1}-р барааны код солих`}
        value={r.code}
        onChange={(e) => onCode(e.target.value)}
        className="tabular max-w-[280px] truncate rounded-lg border border-ink/20 bg-paper px-2 py-1 text-sm focus:border-brand focus:outline-2 focus:outline-brand/25"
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

function Why({ row }: { row: Row }) {
  const r = row.result;
  const cand = r.candidates.find((c) => c.hs6 === row.code);
  const path = codePath(row.code, cand?.text_mn || cand?.text || r.code_text);
  const nats = natsFor(r, row.code);
  return (
    <div className="flex flex-col gap-2 text-sm text-ink/80">
      {row.fromMemory && !row.edited && (
        <p className="font-medium text-brand">Энэ барааг өмнө {formatCode(row.code)} кодоор баталсан тул тэр кодыг авлаа.</p>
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
