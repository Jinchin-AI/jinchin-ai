"use client";

import { useEffect, useRef, useState } from "react";
import { ApiError, canRetry, classifyChunked, codeInfo, errorText, MAX_LINES, untilAborted, type Candidate, type ClassifyResult } from "@/lib/api";
import { codeLabel, reclassify } from "@/lib/clarify";
import { loadMemory } from "@/lib/decisions";
import { appendRows, batchOf } from "@/lib/batch";
import { dropDraft, loadDraft, saveDraft, type Draft, type Saved } from "@/lib/draft";
import type { CostSettings } from "@/lib/cost";
import { findMemory, type MemoryEntry } from "@/lib/memory";
import { newRow, withCandidate, type Row } from "@/lib/rows";
import { clip, FileError, MAX_DESCRIPTION, numberList } from "@/lib/file-check";
import { extractItems, parseInvoiceFile, sheetNotes, type LineInfo } from "@/lib/spreadsheet";
import { Accuracy } from "./accuracy";
import { NO_SETTINGS } from "./cost-fields";
import { DraftOffer } from "./invoice/draft-offer";
import { AlertIcon } from "./icons";
import { CHUNK, Results } from "./invoice/results";
import { Steps } from "./invoice/steps";
import { UploadPanel, type UploadInfo } from "./invoice/upload-panel";

type State =
  | { status: "idle" }
  | { status: "loading"; done: number; total: number; rows: Row[] }
  | { status: "done"; total: number; rows: Row[]; warning?: string; /** How long classifying took. */ seconds: number }
  | { status: "error"; message: string };

function lines(text: string): string[] {
  return text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
}

/** The invoice page. Its state and the classification run are here; the parts it shows are in ./invoice/. */
export function Invoice() {
  const [text, setText] = useState("");
  const [upload, setUpload] = useState<UploadInfo | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  /** The file whose reading failed on the server side, so the clerk can try again without choosing it again. */
  const [failedFile, setFailedFile] = useState<File | null>(null);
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

  const [settings, setSettings] = useState<CostSettings>(NO_SETTINGS);
  const [saved, setSaved] = useState<Saved>({});
  /** Work found from an earlier visit, offered until the clerk opens it or starts something else. */
  const [draft, setDraft] = useState<Draft | null>(null);

  useEffect(() => {
    let alive = true;
    loadDraft().then((d) => {
      if (alive) setDraft(d);
    });
    return () => {
      alive = false;
    };
  }, []);

  // A refresh or a closed tab must not lose an invoice that took an hour to check.
  useEffect(() => {
    if (state.status !== "done" || state.rows.length === 0) return;
    const { rows, total, seconds } = state;
    const timer = setTimeout(() => saveDraft({ text, upload, hints, infos, rows, total, seconds, settings, saved }), 600);
    return () => clearTimeout(timer);
  }, [state, text, upload, hints, infos, settings, saved]);

  function openDraft(d: Draft) {
    setText(d.text);
    setUpload(d.upload);
    setHints(d.hints);
    setInfos(d.infos);
    setSettings(d.settings);
    setSaved(d.saved);
    setState({ status: "done", rows: d.rows, total: d.total, seconds: d.seconds });
    setDraft(null);
  }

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
    if (!retry) {
      setSettings({ ...NO_SETTINGS, currency: upload?.sheet.currency ?? null });
      setSaved({});
      setDraft(null);
    }
    const { signal } = controller;
    const before = retry && state.status === "done" ? state.seconds : 0;
    const startedAt = Date.now();
    const seconds = () => before + (Date.now() - startedAt) / 1000;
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
        return next.length > 0 ? { status: "done", total, rows: next, seconds: seconds() } : { status: "idle" };
      });
    } catch (e) {
      if (!live()) return; // a new invoice was started meanwhile
      if (e instanceof DOMException && e.name === "AbortError") {
        setState((prev) =>
          prev.status === "loading" && prev.rows.length > 0 ? { status: "done", total, rows: prev.rows, seconds: seconds() } : { status: "idle" },
        );
        return;
      }
      const msg = errorText(e);
      setState((prev) =>
        prev.status === "loading" && prev.rows.length > 0
          ? { status: "done", total, rows: prev.rows, warning: msg, seconds: seconds() }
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
      const { declQty, value, origin } = r;
      return { ...row, auto: prevRow.auto, declQty, value, origin, clarified: [...steps, { question, answer, from, to }] };
    });
  }

  function clearAll() {
    if (rows.length > 0) dropDraft();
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

      <Steps step={step} />

      {state.status === "idle" && draft && (
        <DraftOffer
          draft={draft}
          onOpen={() => openDraft(draft)}
          onDrop={() => {
            dropDraft();
            setDraft(null);
          }}
        />
      )}

      {state.status === "done" || state.status === "loading" ? null : (
        <UploadPanel
          text={text}
          setText={setText}
          upload={upload}
          changeUpload={changeUpload}
          uploadError={uploadError}
          failedFile={failedFile}
          reading={reading}
          notes={notes}
          showPaste={showPaste}
          setShowPaste={setShowPaste}
          itemCount={items.length}
          tooMany={tooMany}
          fileRef={fileRef}
          handleFile={handleFile}
          run={run}
          clearAll={clearAll}
        />
      )}

      {state.status === "idle" && !upload && !text && <Accuracy />}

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
              ? { fileName: upload.sheet.fileName, file: upload.file, rows: [...upload.sheet.before, ...upload.sheet.rows], sheetName: upload.sheet.sheetName, currency: upload.sheet.currency }
              : { fileName: "nekhemjlekh", file: null, rows: [["Барааны тайлбар"], ...items.map((l) => [l])] }
          }
          warning={state.status === "done" ? state.warning : undefined}
          seconds={state.status === "done" ? state.seconds : null}
          settings={settings}
          setSettings={setSettings}
          saved={saved}
          setSaved={setSaved}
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
