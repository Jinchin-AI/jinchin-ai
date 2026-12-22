"use client";

import { useEffect, useRef, useState } from "react";
import { ApiError, canRetry, classifyChunked, codeInfo, errorText, MAX_LINES, supplierReply, untilAborted, type Candidate, type ClassifyResult } from "@/lib/api";
import { codeLabel, reclassify, reclassifyMany } from "@/lib/clarify";
import { loadChoices, loadMemory } from "@/lib/decisions";
import { appendRows, batchOf } from "@/lib/batch";
import { dropShipment, keep, listShipments, loadShipment, newId, NOT_SHIPPED, saveShipment, summary, type Draft, type Saved, type Shipment, type Shipped, type Target } from "@/lib/draft";
import type { CostSettings } from "@/lib/cost";
import { findMemory, type MemoryEntry } from "@/lib/memory";
import { packRows, withoutPacks, withPacks, type PackLine, type Packing } from "@/lib/packing";
import { can } from "@/lib/roles";
import { newRow, withCandidate, type Row } from "@/lib/rows";
import { clip, FileError, MAX_DESCRIPTION, numberList } from "@/lib/file-check";
import { extractItems, parseInvoiceFile, sheetNotes, type LineInfo } from "@/lib/spreadsheet";
import { openQuestions, type Sent } from "@/lib/supplier-letter";
import { Accuracy } from "./accuracy";
import { NO_SETTINGS } from "./cost-fields";
import { ShipmentList } from "./invoice/shipment-list";
import { AlertIcon } from "./icons";
import { Results } from "./invoice/results";
import type { Outcome } from "./invoice/supplier-reply";
import { UploadPanel, type UploadInfo } from "./invoice/upload-panel";
import { HowItWorks } from "./invoice/how-it-works";
import { CHUNK, Working } from "./invoice/working";
import { fetchMe, useMe } from "./use-me";

type State =
  | { status: "idle" }
  | { status: "loading"; done: number; total: number; rows: Row[] }
  | { status: "done"; total: number; rows: Row[]; warning?: string; /** How long classifying took. */ seconds: number }
  | { status: "error"; message: string };

/** What one run classifies: the lines, and what the file says about each. */
type Input = { items: string[]; hints: (string | null)[]; infos: LineInfo[]; currency: string | null };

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
  const [sent, setSent] = useState<Sent | null>(null);
  const [shipped, setShipped] = useState<Shipped>(NOT_SHIPPED);
  /** The shipment page asked for an invoice to be added to that shipment. */
  const [joins, setJoins] = useState<{ target: Target; name: string } | null>(null);
  const [packing, setPacking] = useState<Packing | null>(null);
  /** The view of the AI at work is open. */
  const [working, setWorking] = useState(false);
  /** Invoices kept in this browser, offered on the start page. */
  const [shipments, setShipments] = useState<Shipment[]>([]);
  const me = useMe();
  /** The id the invoice on screen is kept under; a new run gets a new one. */
  const [shipId, setShipId] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    fetchMe().then(async (who) => {
      const list = await listShipments(who);
      if (alive) setShipments(list);
    });
    // The dashboard links to one of these invoices with ?open=<id>.
    const wanted = new URLSearchParams(window.location.search).get("open");
    if (wanted) {
      window.history.replaceState(null, "", "/invoice");
      fetchMe().then((who) => loadShipment(wanted, who)).then((d) => {
        if (alive && d) openDraft(d, wanted);
      });
    }
    const ship = new URLSearchParams(window.location.search).get("ship");
    if (ship) {
      window.history.replaceState(null, "", "/invoice");
      // What is on screen stays in the list of invoices; a new one starts.
      clearAll();
      // eslint-disable-next-line react-hooks/set-state-in-effect -- the address says it once, when the page opens
      setJoins({ target: { into: ship }, name: "сонгосон" });
      loadChoices().then((c) => {
        const s = c.ships.find((x) => x.id === ship);
        // Not one this person can add to: the invoice starts without it.
        if (alive) setJoins((j) => (j && s ? { ...j, name: s.name } : null));
      }, () => {});
    }
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the page opens
  }, []);

  // A refresh, a closed tab or the next invoice must not lose one that took an hour to check.
  const onScreen = (): (Omit<Draft, "at"> & { id: string }) | null =>
    state.status === "done" && state.rows.length > 0 && shipId
      ? { id: shipId, owner: me?.id, text, upload, hints, infos, rows: state.rows, total: state.total, seconds: state.seconds, settings, saved, sent, packing, shipped }
      : null;
  useEffect(() => {
    if (state.status !== "done" || state.rows.length === 0 || !shipId) return;
    const { rows, total, seconds } = state;
    const timer = setTimeout(() => saveShipment({ id: shipId, owner: me?.id, text, upload, hints, infos, rows, total, seconds, settings, saved, sent, packing, shipped }), 600);
    return () => clearTimeout(timer);
  }, [state, text, upload, hints, infos, settings, saved, sent, packing, shipped, shipId, me?.id]);

  async function openShipment(id: string) {
    const d = await loadShipment(id, await fetchMe());
    if (d) openDraft(d, id);
    else {
      await dropShipment(id);
      setShipments(await listShipments(await fetchMe()));
    }
  }

  function openDraft(d: Draft, id: string) {
    setText(d.text);
    setUpload(d.upload);
    setHints(d.hints);
    setInfos(d.infos);
    setSettings(d.settings);
    setSaved(d.saved);
    setSent(d.sent ?? null);
    setPacking(d.packing ?? null);
    setShipped(d.shipped ?? NOT_SHIPPED);
    setState({ status: "done", rows: d.rows, total: d.total, seconds: d.seconds });
    setShipId(id);
  }

  const typed = lines(text);
  const items = typed.map(clip);
  const long = typed.flatMap((l, i) => (l.length > MAX_DESCRIPTION ? [i + 1] : []));
  const notes = [
    ...(upload ? sheetNotes(upload.sheet, upload.column, upload.skipHeader) : []),
    ...(long.length ? [`${long.length} барааны тайлбар хэт урт тул эхний ${MAX_DESCRIPTION} тэмдэгтийг л ашиглана. Барааны дугаар: ${numberList(long)}.`] : []),
  ];
  const tooMany = items.length > MAX_LINES;
  const current: Input = { items, hints: upload ? hints : [], infos: upload ? infos : [], currency: upload?.sheet.currency ?? null };
  const rows = state.status === "done" || state.status === "loading" ? state.rows : [];
  // The count stored when classification started, not the number of rows that came back.
  const batch = batchOf("total" in state ? state.total : 0, rows.length);

  async function handleFile(file: File | undefined) {
    if (!file || reading) return;
    setUploadError(null);
    setFailedFile(null);
    setReading("Файлыг уншиж байна…");
    try {
      const sheet = await parseInvoiceFile(file, setReading);
      const info = { sheet, file, column: sheet.defaultColumn, skipHeader: sheet.defaultSkipHeader, details: sheet.detailColumns, hsColumn: sheet.hsColumn };
      const input = applyUpload(info);
      // A file that reads cleanly starts by itself. One with a warning waits for the clerk.
      if (input.items.length <= MAX_LINES && sheetNotes(sheet, info.column, info.skipHeader).length === 0) run(false, input);
    } catch (e) {
      if (e instanceof ApiError && canRetry(e)) setFailedFile(file);
      setUploadError(e instanceof FileError || e instanceof ApiError ? e.message : "Файлыг уншиж чадсангүй. Дахин оролдоно уу.");
    } finally {
      setReading(null);
    }
  }

  /** Products typed or pasted instead of a file: they start at once. */
  function handleText(list: string) {
    const items = lines(list).map(clip);
    setFailedFile(null);
    setUploadError(items.length > MAX_LINES ? `Нэг удаад ${MAX_LINES} хүртэл бараа оруулна. Та ${items.length} бараа оруулсан байна.` : null);
    if (items.length === 0 || items.length > MAX_LINES) return;
    setText(list);
    setUpload(null);
    setHints([]);
    setInfos([]);
    run(false, { items, hints: [], infos: [], currency: null });
  }

  function applyUpload(info: UploadInfo): Input {
    const extracted = extractItems(info.sheet, info.column, info.skipHeader, info.details, info.hsColumn);
    setUpload(info);
    setText(extracted.map((x) => x.line).join("\n"));
    setHints(extracted.map((x) => x.hs));
    setInfos(extracted.map((x) => x.info));
    setState({ status: "idle" });
    return { items: extracted.map((x) => clip(x.line)), hints: extracted.map((x) => x.hs), infos: extracted.map((x) => x.info), currency: info.sheet.currency ?? null };
  }

  function changeUpload(patch: Partial<UploadInfo>) {
    if (!upload) return;
    const next = { ...upload, ...patch };
    next.details = next.details.filter((d) => d !== next.column && d !== next.hsColumn);
    applyUpload(next);
  }

  /** Classify every product, or with `retry` only the ones that are still missing. */
  async function run(retry = false, input?: Input) {
    const { items, hints: supplier, infos: lineInfo, currency } = input ?? current;
    if (items.length === 0 || items.length > MAX_LINES || abortRef.current) return; // one run at a time
    const start = retry ? rows.length : 0;
    const todo = items.slice(start);
    const total = items.length;
    if (todo.length === 0) return;
    const controller = new AbortController();
    abortRef.current = controller;
    if (!retry) {
      setSettings({ ...NO_SETTINGS, currency });
      setSaved({});
      setSent(null);
      setPacking(null);
      setShipped(joins ? { ...NOT_SHIPPED, target: joins.target } : NOT_SHIPPED);
      setJoins(null);
      setShipId(newId());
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
    setWorking(true);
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

  /** A packing list read against the invoice; null takes it away. */
  function readPacking(read: { fileName: string; lines: PackLine[] } | null) {
    // Names do not change while the clerk edits codes, so the match holds for the rows as they are by then.
    const { packs, extra } = read ? packRows(rows.map((r) => r.line?.cell ?? r.source), read.lines) : { packs: [], extra: [] };
    setState((prev) => (prev.status === "done" ? { ...prev, rows: read ? withPacks(prev.rows, packs) : withoutPacks(prev.rows) } : prev));
    setPacking(read ? { fileName: read.fileName, lines: read.lines.length, extra } : null);
  }

  function setRow(i: number, next: (r: Row) => Row) {
    setState((prev) =>
      prev.status === "done" || prev.status === "loading" ? { ...prev, rows: prev.rows.map((r, j) => (j === i ? next(r) : r)) } : prev,
    );
  }

  /** The row after the AI classified it again with one more answer. */
  function answeredRow(prevRow: Row, next: ClassifyResult, question: string, answer: string): Row {
    const known = (code: string | null | undefined) => prevRow.result.candidates.find((c) => c.hs6 === code);
    const row = newRow(withCandidate(withCandidate(next, known(prevRow.supplierHs)), known(prevRow.memory?.code)), {
      source: prevRow.source,
      memory: prevRow.memory,
      supplierHs: prevRow.supplierHs,
      clarified: true,
      line: prevRow.line,
    });
    const from = codeLabel(prevRow.result, prevRow.code, prevRow.nat);
    const to = codeLabel(row.result, row.code, row.nat);
    return { ...row, auto: prevRow.auto, clarified: [...(prevRow.clarified ?? []), { question, answer, from, to }] };
  }

  /** Put `row` in place. If the clerk changed the row (or opened another invoice) while waiting, their version stays. */
  function replaceRow(i: number, prevRow: Row, row: Row) {
    setRow(i, (r) =>
      r.result === prevRow.result && r.code === prevRow.code && r.nat === prevRow.nat && r.state === prevRow.state
        ? { ...row, declQty: r.declQty, value: r.value, origin: r.origin, pack: r.pack }
        : r,
    );
  }

  async function clarifyRow(i: number, answer: string): Promise<Row | null> {
    const prevRow = rows[i];
    if (!prevRow) return null;
    const question = prevRow.result.clarifying_question ?? "";
    const row = answeredRow(prevRow, await reclassify(prevRow.source, prevRow.clarified ?? [], question, answer), question, answer);
    replaceRow(i, prevRow, row);
    return row;
  }

  /** Match the supplier's reply to the open questions, and classify every answered product again. */
  async function readReply(masked: string): Promise<Outcome[]> {
    const asked = (sent?.list ?? openQuestions(rows))
      .map((q, k) => ({ ...q, n: k + 1, theirs: sent?.questions[k] ?? q.question }))
      .filter((q) => rows[q.line - 1]?.source === q.product && rows[q.line - 1].state !== "ready");
    if (asked.length === 0) return [];
    const answers = await supplierReply(
      asked.map(({ n, line, product, theirs, answers }) => ({ n, line, product, question: theirs, answers })),
      masked,
    );
    const found = asked.flatMap((q) => {
      const a = answers.find((x) => x.n === q.n);
      return a ? [{ ...q, ...a, row: rows[q.line - 1] }] : [];
    });
    const results = found.length
      ? await reclassifyMany(found.map((f) => ({ source: f.product, steps: f.row.clarified ?? [], question: f.question, answer: f.answer })))
      : [];
    return asked.map((q) => {
      const base = { line: q.line, product: q.product, question: q.question };
      const k = found.findIndex((f) => f.n === q.n);
      if (k < 0) return base;
      const { answer, quote, row: prevRow } = found[k];
      const next = results[k];
      if (!next) return { ...base, answer, quote, failed: true };
      const row = answeredRow(prevRow, next, q.question, answer);
      replaceRow(q.line - 1, prevRow, row);
      const step = row.clarified!.at(-1)!;
      return { ...base, answer, quote, from: step.from, to: step.to, ready: row.state === "ready" };
    });
  }

  /** Start over. The invoice on screen stays in the list. */
  async function clearAll() {
    const d = onScreen();
    abortRef.current?.abort();
    abortRef.current = null;
    setWaitUntil(null);
    setText("");
    setUpload(null);
    setUploadError(null);
    setFailedFile(null);
    setHints([]);
    setInfos([]);
    setWorking(false);
    setSent(null);
    setPacking(null);
    setShipId(null);
    setState({ status: "idle" });
    if (fileRef.current) fileRef.current.value = "";
    if (d) {
      // On the list at once, newest first, while the browser is still storing it.
      setShipments((prev) => keep([summary({ ...d, at: Date.now() }), ...prev.filter((x) => x.id !== d.id)]));
      await saveShipment(d);
    }
    setShipments(await listShipments(await fetchMe()));
  }

  return (
    <div className={`flex w-full flex-col gap-5 ${state.status === "loading" || state.status === "done" ? "max-w-[1040px]" : "max-w-[900px]"}`}>
      {state.status !== "loading" && state.status !== "done" && (
      // On a laptop the start is exactly one screen: heading, the ring with the upload, the other ways in.
      // The ring takes the height that is left (upload-panel.tsx); the rest of the page begins below the fold.
      <div className={upload ? "contents" : "flex flex-col gap-5 lg:h-[calc(100svh-var(--top)-51px)] lg:min-h-[560px]"}>
        <div className="relative isolate flex shrink-0 flex-col items-center gap-4 pt-4 text-center sm:pt-[clamp(4px,calc(2.5svh_-_8px),24px)]">
          <div aria-hidden className="pointer-events-none absolute top-[-240px] left-1/2 -z-10 h-[1000px] w-[min(1400px,100vw)] -translate-x-1/2 bg-[radial-gradient(closest-side,var(--glow),transparent)]" />
          {me?.workspace?.name && <p className="anim-rise -mb-1 rounded-full bg-brand/10 px-3.5 py-1 text-sm font-medium text-brand-strong">Ажлын орчин: {me.workspace.name}</p>}
          <h1 className="anim-rise text-[clamp(34px,min(8.4vw,5.8svh),64px)] leading-[1.06] font-bold tracking-[-0.04em] text-balance">
            Нэхэмжлэхээ оруулаарай.
            <br />
            <span className="bg-gradient-to-r from-[var(--g1)] to-[var(--g2)] bg-clip-text text-transparent">Кодыг нь Жинчин AI олно.</span>
          </h1>
          <p className="anim-rise mx-auto max-w-[600px] text-[17px] text-balance text-ink/65 sm:text-[clamp(16px,2.4svh,19px)] lg:max-w-[880px] lg:text-[17px]" style={{ animationDelay: "70ms" }}>
            Бараа бүрийн 8 оронтой код, татвар, гаалийн шаардлага нэг дор. Мэдүүлгийн Excel-ээ шууд татаарай.
          </p>
        </div>
        {joins && (
          <p role="status" className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 self-center rounded-full bg-brand/10 px-5 py-2 text-sm text-brand-strong">
            <span>
              Энэ нэхэмжлэх <strong>{joins.name}</strong> ачаанд нэмэгдэнэ.
            </span>
            <button type="button" onClick={() => setJoins(null)} className="font-semibold underline underline-offset-4">
              Болих
            </button>
          </p>
        )}
        <UploadPanel
          upload={upload}
          changeUpload={changeUpload}
          uploadError={uploadError}
          failedFile={failedFile}
          reading={reading}
          notes={notes}
          itemCount={items.length}
          tooMany={tooMany}
          fileRef={fileRef}
          handleFile={handleFile}
          onText={handleText}
          onRun={() => run()}
          onClear={clearAll}
          fill={!upload}
        />
      </div>
      )}

      {state.status === "idle" && !upload && (
        <ShipmentList
          list={shipments}
          sends={!!me && !can(me.role, "approve")}
          onOpen={openShipment}
          onDrop={async (id) => {
            await dropShipment(id);
            setShipments(await listShipments(await fetchMe()));
          }}
        />
      )}

      {state.status === "idle" && !upload && <Accuracy />}

      {state.status === "idle" && !upload && <HowItWorks />}

      <div aria-live="polite" className="contents">

        {state.status === "error" && (
          <div role="alert" className="flex items-center gap-2 rounded-3xl bg-warn/[0.06] p-6 text-[15px]">
            <AlertIcon className="size-4 text-warn" />
            <span className="font-semibold text-warn">Код олж чадсангүй.</span> {state.message}
          </div>
        )}

      </div>

      {working && (state.status === "loading" || state.status === "done") && (
        <Working
          file={upload ? upload.sheet.fileName : "Бичсэн бараа"}
          items={items}
          rows={state.rows}
          running={state.status === "loading"}
          waitUntil={waitUntil}
          onStop={() => abortRef.current?.abort()}
          onClose={() => setWorking(false)}
        />
      )}

      {!working && state.status === "done" && (
        <Results
          rows={state.rows}
          batch={batch}
          source={upload ? upload.sheet.fileName : "Бичсэн бараа"}
          sourceData={
            upload
              ? { fileName: upload.sheet.fileName, file: upload.file, rows: [...upload.sheet.before, ...upload.sheet.rows], sheetName: upload.sheet.sheetName, currency: upload.sheet.currency }
              : { fileName: "nekhemjlekh", file: null, rows: [["Барааны нэр"], ...items.map((l) => [l])] }
          }
          warning={state.warning}
          seconds={state.seconds}
          settings={settings}
          setSettings={setSettings}
          saved={saved}
          setSaved={setSaved}
          sent={sent}
          setSent={setSent}
          packing={packing}
          onPacking={readPacking}
          shipId={shipId}
          shipped={shipped}
          setShipped={setShipped}
          setRow={setRow}
          onClarify={clarifyRow}
          onReadReply={readReply}
          onRetry={() => run(true)}
          onNew={clearAll}
        />
      )}
    </div>
  );
}
