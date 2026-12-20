import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { canRetry, errorText } from "@/lib/api";
import { askOf, nextAsk } from "@/lib/ask";
import type { Batch } from "@/lib/batch";
import { rowCosts, type CostSettings } from "@/lib/cost";
import { buildWorkbook, type Source } from "@/lib/declaration";
import { saveDecisions } from "@/lib/decisions";
import { toSave, type Unsaved } from "@/lib/export-history";
import type { Saved } from "@/lib/draft";
import { formatCode, formatNatCode } from "@/lib/hs";
import { openQuestions, type Sent } from "@/lib/supplier-letter";
import { confirmRow, pickCode, pickNat, pickTyped, type Row } from "@/lib/rows";
import type { ClarifyFailure } from "../clarify-steps";
import { AskScreen, type Done } from "./ask";
import { useFx } from "../cost-fields";
import { CostPanel } from "./cost-panel";
import { GoodsRow } from "./goods-row";
import { PendingRow } from "./pending-row";
import { Report } from "./report";
import { BorderSummary, ExportStatus, IncompleteNotice, RunStats, type ExcelMessage, type HistoryState } from "./results-notices";
import { ResultsToolbar, type Filter, type Progress } from "./results-toolbar";
import { BusyNotice } from "./status";
import { Summary } from "./summary";
import { SupplierLetter } from "./supplier-letter";
import { SupplierReply, type Outcome } from "./supplier-reply";
import { CHUNK } from "./working";

function download(name: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** "7-р барааны код: 7304.39.00" */
function codeText(i: number, r: Row): string {
  return `${i + 1}-р барааны код: ${r.nat ? formatNatCode(r.nat) : formatCode(r.code)}`;
}

/** summary: what the AI did and needs. ask: one question at a time. table: every detail at once. */
type View = "summary" | "ask" | "table";

/** The classified products, in one of three views, with the download and the supplier's message. */
export function Results({
  rows,
  pending,
  progress,
  waitUntil,
  source,
  sourceData,
  batch,
  warning,
  seconds,
  settings,
  setSettings,
  saved,
  setSaved,
  sent,
  setSent,
  setRow,
  onClarify,
  onReadReply,
  onRetry,
  onStop,
  onNew,
}: {
  rows: Row[];
  pending: string[];
  progress: Progress | null;
  waitUntil: number | null;
  source: string;
  sourceData: Source;
  batch: Batch;
  warning?: string;
  /** How long classifying took; null while it runs. */
  seconds: number | null;
  settings: CostSettings;
  setSettings: Dispatch<SetStateAction<CostSettings>>;
  /** What the history already has, by row, so a second download does not save it twice. */
  saved: Saved;
  setSaved: Dispatch<SetStateAction<Saved>>;
  /** The message copied for the supplier. */
  sent: Sent | null;
  setSent: (sent: Sent | null) => void;
  setRow: (i: number, next: (r: Row) => Row) => void;
  /** The row with its new code. */
  onClarify: (i: number, answer: string) => Promise<Row | null>;
  onReadReply: (masked: string) => Promise<Outcome[]>;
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
  /** The Excel download and the history save succeed or fail separately, so each has its own message. */
  const [excel, setExcel] = useState<ExcelMessage | null>(null);
  const [history, setHistory] = useState<HistoryState>({ state: "idle" });
  /** Rows of the last download that are not in the history yet, with their record ids. */
  const [unsaved, setUnsaved] = useState<Unsaved[]>([]);
  /** True while a download or save runs: a ref, because a second click can come before the buttons update. */
  const lock = useRef(false);
  /** True while an answer is processed, for the same reason. */
  const replying = useRef(false);
  const [jump, setJump] = useState(-1);
  const [exporting, setExporting] = useState(false);
  const [asking, setAsking] = useState(false);
  const [reading, setReading] = useState(false);
  const [view, setView] = useState<View>("summary");
  const [current, setCurrent] = useState(0);
  /** The row settled last, as it was before, so one click brings it back. */
  const [last, setLast] = useState<(Done & { before: Row }) | null>(null);
  /** The rows as they were before the supplier's reply was read. */
  const beforeReply = useRef<Row[]>([]);
  const questions = openQuestions(rows);
  /** Null until the clerk opens or closes the cost panel: it opens by itself when the invoice has prices. */
  const [costOpen, setCostOpen] = useState<boolean | null>(null);
  const fx = useFx();
  const costs = rowCosts(rows, settings, fx.rates);
  const showCost = costOpen ?? rows.some((r) => r.line?.amount);

  const ready = rows.filter((r) => r.state === "ready").length;
  const check = rows.filter((r) => r.state === "check").length;
  const senior = rows.filter((r) => r.state === "senior").length;
  const noNat = rows.filter((r) => !r.nat).length;

  const needle = query.trim().toLowerCase();
  const shown = rows
    .map((row, index) => ({ row, index }))
    .filter(
      ({ row }) =>
        (filter === "all" || (filter === "check" ? row.state !== "ready" : row.state === "ready")) &&
        (!needle || row.result.description.toLowerCase().includes(needle) || (row.nat ?? row.code).startsWith(needle.replaceAll(".", ""))),
    );

  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [view, current]);

  /** After row `i` became `next`: its next question, the next row, or the summary when nothing is left. */
  function move(i: number, next: Row, text: string) {
    setLast({ index: i, text, before: rows[i] });
    if (askOf(next) && !next.asked) return;
    const target = nextAsk(rows.map((r, j) => (j === i ? next : r)), i);
    if (target === null) setView("summary");
    else setCurrent(target);
  }

  /** A choice made on the question screen. */
  function settle(i: number, change: (r: Row) => Row, text?: string) {
    const next = change(rows[i]);
    setRow(i, () => next);
    move(i, next, text ?? codeText(i, next));
  }

  function undo() {
    if (!last) return;
    setRow(last.index, () => last.before);
    setCurrent(last.index);
    setLast(null);
  }

  function ask(i: number | null) {
    const target = i ?? nextAsk(rows, -1);
    if (target === null) return;
    setLast(null);
    setCurrent(target);
    setView("ask");
  }

  async function reply(i: number, text: string): Promise<Row | null> {
    const a = text.trim();
    if (!a || replying.current) return null;
    replying.current = true;
    setBusy({ index: i, answer: a });
    setRowError((prev) => ({ ...prev, [i]: null }));
    try {
      const next = await onClarify(i, a);
      setAnswer((prev) => ({ ...prev, [i]: "" }));
      return next;
    } catch (e) {
      setRowError((prev) => ({ ...prev, [i]: { answer: a, message: errorText(e), canRetry: canRetry(e) } }));
      return null;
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
      const { blob, fileName, keptOriginal } = await buildWorkbook(sourceData, rows, { settings, fx });
      download(fileName, blob);
      const copied = /\.xlsx$/i.test(sourceData.file?.name ?? "") && !keptOriginal ? " Эх файлыг хэвээр нь хадгалж чадаагүй тул нэхэмжлэхийг шинэ хуудсанд хуулсан." : "";
      setExcel({ ok: true, text: `Excel файлыг татлаа.${copied}` });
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

  const dialogs = (
    <>
      {asking && questions.length > 0 && (
        <SupplierLetter
          list={questions}
          onCopied={(message) => {
            setSent(message);
            for (const q of message.list) setRow(q.line - 1, (r) => ({ ...r, asked: true }));
          }}
          onClose={() => setAsking(false)}
        />
      )}
      {reading && (
        <SupplierReply
          count={(sent?.list ?? questions).length}
          onRead={(masked) => {
            beforeReply.current = rows;
            return onReadReply(masked);
          }}
          onUndo={() => beforeReply.current.forEach((r, i) => setRow(i, () => r))}
          onClose={() => setReading(false)}
        />
      )}
    </>
  );
  const report = batch.complete && <Report source={source} rows={rows} costs={costs} settings={settings} fx={fx} />;

  if (view === "ask" && rows[current] && askOf(rows[current]))
    return (
      <>
        <AskScreen
          key={current}
          rows={rows}
          i={current}
          busy={busy?.index === current ? busy.answer : null}
          error={rowError[current]}
          done={last}
          onGo={(i) => ask(i)}
          onReply={async (v) => {
            const next = await reply(current, v);
            if (next) move(current, next, codeText(current, next));
          }}
          onConfirm={() => settle(current, confirmRow)}
          onNat={(code) => settle(current, (r) => pickNat(r, code))}
          onCode={(hs6) => settle(current, (r) => pickCode(r, hs6))}
          onTyped={({ cand, nat }) => settle(current, (r) => pickTyped(r, cand, nat))}
          onSupplier={() => settle(current, (r) => ({ ...r, asked: true }), `${current + 1}-р барааны асуултыг нийлүүлэгчээс асууна.`)}
          onSenior={() => settle(current, (r) => ({ ...r, state: "senior" }), `${current + 1}-р барааг ахлах хянана.`)}
          onUndo={undo}
          onAll={() => setView("summary")}
        />
        {report}
      </>
    );

  if (view !== "table")
    return (
      <>
        {!progress && !batch.complete && <IncompleteNotice batch={batch} warning={warning} onRetry={onRetry} />}
        <Summary
          rows={rows}
          batch={batch}
          seconds={seconds}
          costs={costs}
          sent={!!sent && questions.every((q) => sent.list.some((s) => s.line === q.line && s.question === q.question))}
          busy={exporting || history.state === "saving"}
          onAsk={ask}
          onLetter={() => setAsking(true)}
          onReplyFrom={() => setReading(true)}
          onExport={exportExcel}
          onReport={() => window.print()}
          onTable={() => setView("table")}
          onNew={onNew}
          onNat={(i, code) => setRow(i, (row) => pickNat(row, code))}
          onCode={(i, hs6) => setRow(i, (row) => pickCode(row, hs6))}
          onTyped={(i, { cand, nat }) => setRow(i, (row) => pickTyped(row, cand, nat))}
          onSenior={(i, to) => setRow(i, (row) => ({ ...row, state: to ? "senior" : "check" }))}
          onQty={(i, v) => setRow(i, (row) => ({ ...row, declQty: v }))}
          status={<ExportStatus excel={excel} history={history} onRetry={retrySave} />}
        />
        {dialogs}
        {report}
      </>
    );

  return (
    <section aria-label="Үр дүн" className="flex flex-col gap-3 rounded-3xl bg-ink/[0.03] p-3 md:p-4">
      <button type="button" onClick={() => setView("summary")} className="self-start text-[15px] underline underline-offset-4">
        Үр дүн рүү буцах
      </button>
      <ResultsToolbar
        source={source}
        progress={progress}
        batch={batch}
        rowCount={rows.length}
        ready={ready}
        check={check}
        senior={senior}
        noNat={noNat}
        filter={filter}
        setFilter={setFilter}
        query={query}
        setQuery={setQuery}
        copied={copied}
        exporting={exporting}
        saving={history.state === "saving"}
        questions={questions.length}
        onAsk={() => setAsking(true)}
        onNext={nextCheck}
        onCopy={copyCodes}
        onExport={exportExcel}
        onReport={() => window.print()}
        onStop={onStop}
        onNew={onNew}
      />

      {dialogs}

      {progress && waitUntil && <BusyNotice key={waitUntil} until={waitUntil} />}

      {!progress && !batch.complete && <IncompleteNotice batch={batch} warning={warning} onRetry={onRetry} />}

      {seconds !== null && batch.complete && <RunStats rows={rows} seconds={seconds} />}

      {!progress && batch.complete && check > 0 && (
        <p className="px-2 text-xs text-ink/65">
          {check} барааны кодыг шалгана уу. Батлаагүй бараа Excel-д «Шалгах» төлөвтэй гарна.
        </p>
      )}

      <ExportStatus excel={excel} history={history} onRetry={retrySave} />

      {!progress && rows.length > 0 && (
        <CostPanel s={settings} set={(patch) => setSettings((prev) => ({ ...prev, ...patch }))} fx={fx} list={costs} open={showCost} setOpen={setCostOpen} />
      )}

      {!progress && <BorderSummary rows={rows} />}

      <div className="overflow-hidden rounded-2xl bg-paper">
        {/* Phones and tablets: each row becomes a small grid (number · description, code, taxes · toggle) so nothing is cut off. */}
        <table className="w-full border-collapse text-left text-sm max-lg:block max-lg:[&_td[colspan='5']]:col-span-2 max-lg:[&_td[colspan='6']]:col-span-full max-lg:[&_tr]:grid max-lg:[&_tr]:grid-cols-[44px_minmax(0,1fr)_44px]">
          <thead className="max-lg:sr-only border-b border-ink/10 text-xs text-ink/60">
            <tr>
              <th scope="col" className="w-12 px-4 py-2.5 font-medium">
                #
              </th>
              <th scope="col" className="px-2 py-2.5 font-medium">
                Бараа
              </th>
              <th scope="col" className="w-[220px] px-2 py-2.5 font-medium">
                БТКУС код
              </th>
              <th scope="col" className="w-[190px] px-2 py-2.5 font-medium">
                Татвар (ойролцоо)
              </th>
              <th scope="col" className="hidden w-[112px] px-2 py-2.5 font-medium lg:table-cell">
                Төлөв
              </th>
              <th scope="col" className="w-12 px-2 py-2.5">
                <span className="sr-only">Дэлгэрэнгүй</span>
              </th>
            </tr>
          </thead>
          <tbody className="max-lg:block">
            {shown.map(({ row: r, index: i }) => (
              <GoodsRow
                key={`${i}:${r.state}:${r.code}:${r.nat}`}
                i={i}
                r={r}
                cost={costs[i]}
                currency={settings.currency}
                showCost={showCost}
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
                onTyped={({ cand, nat }) => setRow(i, (row) => pickTyped(row, cand, nat))}
                onSenior={(to) => setRow(i, (row) => ({ ...row, state: to ? "senior" : "check" }))}
                onQty={(v) => setRow(i, (row) => ({ ...row, declQty: v }))}
                onValue={(v) => setRow(i, (row) => ({ ...row, value: v }))}
                onOrigin={(v) => setRow(i, (row) => ({ ...row, origin: v }))}
              />
            ))}
            {filter === "all" &&
              !needle &&
              pending.map((desc, k) => {
                // The backend works on one chunk of rows at a time; the rest wait their turn.
                const active = !!progress && !waitUntil && k < CHUNK;
                return <PendingRow key={`p${rows.length + k}`} number={rows.length + k + 1} desc={desc} active={active} running={!!progress} />;
              })}
            {shown.length === 0 && pending.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-10 text-center text-ink/60">
                  Тохирох бараа алга. «Бүгд»-ийг сонгох эсвэл хайлтаа арилгана уу.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {report}
    </section>
  );
}
