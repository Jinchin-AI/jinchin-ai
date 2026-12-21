import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { canRetry, errorText } from "@/lib/api";
import { askOf, askQueue, nextAsk, tally } from "@/lib/ask";
import type { Batch } from "@/lib/batch";
import { rowCosts, sumCosts, type CostSettings } from "@/lib/cost";
import { buildWorkbook, type Source } from "@/lib/declaration";
import { saveDecisions } from "@/lib/decisions";
import { toSave, type Unsaved } from "@/lib/export-history";
import type { Saved } from "@/lib/draft";
import { formatCode, formatNatCode } from "@/lib/hs";
import { factOf, openQuestions, type Sent } from "@/lib/supplier-letter";
import type { PackLine, Packing } from "@/lib/packing";
import { readiness } from "@/lib/readiness";
import { can } from "@/lib/roles";
import { confirmRow, pickCode, pickNat, pickTyped, STATE_LABEL, type Row } from "@/lib/rows";
import type { ClarifyFailure } from "../clarify-steps";
import { AskScreen, type Done } from "./ask";
import { useFx } from "../cost-fields";
import { CostPanel } from "./cost-panel";
import { Dashboard } from "./dashboard";
import { GOODS_GRID, GoodsItem } from "./goods-item";
import { Overview } from "./overview";
import { Report } from "./report";
import { ExportStatus, IncompleteNotice, type ExcelMessage, type HistoryState } from "./results-notices";
import { outline, pill } from "./styles";
import { SupplierLetter } from "./supplier-letter";
import { SupplierReply, type Outcome } from "./supplier-reply";
import { useMe } from "../use-me";

function download(name: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** "7-р бараа: 7304.39.00" */
function codeText(i: number, r: Row): string {
  return `${i + 1}-р бараа: ${r.nat ? formatNatCode(r.nat) : formatCode(r.code)}`;
}

/** Longer invoices get a search box. */
const SEARCH_FROM = 8;

type Filter = "all" | "check" | "ready";

/** list: every product. ask: one question at a time. */
type View = "list" | "ask";

/** After the AI: its questions one by one, then the list with one main button for the next step. */
export function Results({
  rows,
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
  packing,
  onPacking,
  setRow,
  onClarify,
  onReadReply,
  onRetry,
  onNew,
}: {
  rows: Row[];
  source: string;
  sourceData: Source;
  batch: Batch;
  warning?: string;
  /** How long the AI took. */
  seconds: number;
  settings: CostSettings;
  setSettings: Dispatch<SetStateAction<CostSettings>>;
  /** What the history already has, by row, so a second download does not save it twice. */
  saved: Saved;
  setSaved: Dispatch<SetStateAction<Saved>>;
  /** The message copied for the supplier. */
  sent: Sent | null;
  setSent: (sent: Sent | null) => void;
  /** The packing list read against the invoice. */
  packing: Packing | null;
  onPacking: (read: { fileName: string; lines: PackLine[] } | null) => void;
  setRow: (i: number, next: (r: Row) => Row) => void;
  /** The row with its new code. */
  onClarify: (i: number, answer: string) => Promise<Row | null>;
  onReadReply: (masked: string) => Promise<Outcome[]>;
  onRetry: () => void;
  onNew: () => void;
}) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [copied, setCopied] = useState(false);
  const [open, setOpen] = useState<Record<number, boolean>>({});
  const [busy, setBusy] = useState<{ index: number; answer: string } | null>(null);
  const [rowError, setRowError] = useState<Record<number, ClarifyFailure | null>>({});
  /** The Excel download and the history save succeed or fail separately, so each has its own message. */
  const [excel, setExcel] = useState<ExcelMessage | null>(null);
  const [history, setHistory] = useState<HistoryState>({ state: "idle" });
  const me = useMe();
  // Rows from someone who may not approve are stored as sent for checking (see decisions-store.ts).
  const savedNote = me && !can(me.role, "approve") ? "Кодуудыг мэдүүлэгчид шалгуулахаар илгээлээ. Хариуг «Түүх» хэсгээс харна." : undefined;
  /** Rows of the last download that are not in the history yet, with their record ids. */
  const [unsaved, setUnsaved] = useState<Unsaved[]>([]);
  /** True while a download or save runs: a ref, because a second click can come before the buttons update. */
  const lock = useRef(false);
  /** True while an answer is processed, for the same reason. */
  const replying = useRef(false);
  const [exporting, setExporting] = useState(false);
  const [asking, setAsking] = useState(false);
  const [reading, setReading] = useState(false);
  const [view, setView] = useState<View>(() => (batch.complete && nextAsk(rows, -1) !== null ? "ask" : "list"));
  const [current, setCurrent] = useState(() => nextAsk(rows, -1) ?? 0);
  /** How many questions this round started with, for "2 / 5". */
  const [round, setRound] = useState(() => askQueue(rows).length);
  /** The row settled last, as it was before, so one click brings it back. */
  const [last, setLast] = useState<(Done & { before: Row }) | null>(null);
  /** The rows as they were before the supplier's reply was read. */
  const beforeReply = useRef<Row[]>([]);
  const questions = openQuestions(rows);
  const [costOpen, setCostOpen] = useState(false);
  /** The dashboard instead of the list. */
  const [board, setBoard] = useState(false);
  /** From the dashboard: the product in the list, opened and in view. */
  function openInList(i: number) {
    setBoard(false);
    setFilter("all");
    setQuery("");
    setOpen((prev) => ({ ...prev, [i]: true }));
    requestAnimationFrame(() => requestAnimationFrame(() => document.getElementById(`goods-${i}`)?.scrollIntoView({ behavior: "smooth", block: "start" })));
  }
  const fx = useFx();
  const costs = rowCosts(rows, settings, fx.rates);
  const total = sumCosts(costs);
  const border = readiness(rows, costs, packing);

  const { ready, mine, supplier, senior } = tally(rows);
  /** The supplier already has every open question. */
  const allSent = !!sent && questions.every((q) => sent.list.some((s) => s.line === q.line && s.question === q.question));

  const needle = query.trim().toLowerCase();
  const shown = rows
    .map((row, index) => ({ row, index }))
    .filter(
      ({ row }) =>
        (filter === "all" || (filter === "ready") === (row.state === "ready")) &&
        (!needle || row.result.description.toLowerCase().includes(needle) || (row.nat ?? row.code).startsWith(needle.replaceAll(".", ""))),
    );

  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [view, current]);

  /** After row `i` became `next`: its next question, the next row, or the list when nothing is left. */
  function move(i: number, next: Row, text: string) {
    setLast({ index: i, text, before: rows[i] });
    if (askOf(next) && !next.asked) return;
    const target = nextAsk(rows.map((r, j) => (j === i ? next : r)), i);
    if (target === null) setView("list");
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
    setRound(askQueue(rows).length);
    setView("ask");
  }

  async function reply(i: number, text: string): Promise<Row | null> {
    const a = text.trim();
    if (!a || replying.current) return null;
    replying.current = true;
    setBusy({ index: i, answer: a });
    setRowError((prev) => ({ ...prev, [i]: null }));
    try {
      return await onClarify(i, a);
    } catch (e) {
      setRowError((prev) => ({ ...prev, [i]: { answer: a, message: errorText(e), canRetry: canRetry(e) } }));
      return null;
    } finally {
      replying.current = false;
      setBusy(null);
    }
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
      setExcel({ ok: true, text: `Excel татлаа.${copied}`, file: true });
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

  if (view === "ask" && rows[current] && askOf(rows[current])) {
    // A question opened from the list can be one that waits for the supplier: it stands alone.
    const of = Math.max(1, round);
    return (
      <>
        <AskScreen
          key={current}
          r={rows[current]}
          i={current}
          n={Math.min(of, Math.max(1, of - mine + 1))}
          total={of}
          busy={busy?.index === current ? busy.answer : null}
          error={rowError[current]}
          done={last}
          onReply={async (v) => {
            const next = await reply(current, v);
            if (next) move(current, next, codeText(current, next));
          }}
          onConfirm={() => settle(current, confirmRow)}
          onNat={(code) => settle(current, (r) => pickNat(r, code))}
          onCode={(hs6) => settle(current, (r) => pickCode(r, hs6))}
          onTyped={({ cand, nat }) => settle(current, (r) => pickTyped(r, cand, nat))}
          onSupplier={factOf(rows[current]) ? () => settle(current, (r) => ({ ...r, asked: true }), `${current + 1}-р барааг нийлүүлэгчээс асууна.`) : null}
          onSenior={() => settle(current, (r) => ({ ...r, state: "senior" }), `${current + 1}-р барааг ахлах хянана.`)}
          onUndo={undo}
          onAll={() => setView("list")}
        />
        {report}
      </>
    );
  }

  const working = exporting || history.state === "saving";
  const write = { label: "Нийлүүлэгчээс асуух", run: () => setAsking(true) };
  const read = { label: "Нийлүүлэгчийн хариу оруулах", run: () => setReading(true) };
  const excelOut = { label: working ? "Бэлдэж байна…" : "Excel татах", run: exportExcel };
  /** The one next step. */
  const next = mine > 0 ? { label: "Хариулах", run: () => ask(null) } : supplier === 0 ? excelOut : allSent ? read : write;
  const title = !batch.complete
    ? `${batch.done} / ${batch.total} бараа`
    : mine > 0
      ? `${mine} асуулт үлдлээ`
      : supplier > 0
        ? allSent
          ? "Нийлүүлэгчийн хариуг хүлээж байна"
          : `${supplier} асуултыг нийлүүлэгчээс асууна`
        : senior > 0
          ? `${ready} код бэлэн, ${senior} барааг ахлах хянана`
          : "Бүх код бэлэн";

  const filters = [
    { id: "all", label: "Бүгд", n: rows.length },
    { id: "check", label: STATE_LABEL.check, n: rows.length - ready },
    { id: "ready", label: STATE_LABEL.ready, n: ready },
  ] as const;

  return (
    <section aria-label="Үр дүн" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-4 px-1 md:pt-2">
        <div className="min-w-0 flex-1 basis-64">
          <h1 className="text-[26px] leading-tight font-bold">{title}</h1>
          <p className="flex gap-x-2 text-sm text-ink/65">
            <span className="truncate">{source}</span>
            <button type="button" onClick={onNew} className="shrink-0 font-semibold text-brand underline-offset-4 hover:underline">
              Шинэ нэхэмжлэх
            </button>
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          {batch.complete && next !== excelOut && (
            <button type="button" onClick={excelOut.run} disabled={working} className={`${pill} border border-ink/20 hover:bg-ink/5`}>
              {excelOut.label}
            </button>
          )}
          {batch.complete && (
            <button type="button" onClick={next.run} disabled={next === excelOut && working} className={`${pill} bg-brand text-on-brand hover:bg-brand-strong`}>
              {next.label}
            </button>
          )}
        </div>
      </div>

      {dialogs}
      {!batch.complete && <IncompleteNotice batch={batch} warning={warning} onRetry={onRetry} />}
      <ExportStatus excel={excel} history={history} onRetry={retrySave} onNew={onNew} savedNote={savedNote} />
      <Overview
        rows={rows}
        ready={ready}
        seconds={batch.complete ? seconds : null}
        total={total}
        costOpen={costOpen}
        onCost={() => setCostOpen((v) => !v)}
        border={border}
        onBoard={() => setBoard(true)}
      />
      {costOpen && (
        <div className="overflow-hidden rounded-2xl border border-ink/15">
          <CostPanel s={settings} set={(patch) => setSettings((prev) => ({ ...prev, ...patch }))} fx={fx} list={costs} onClose={() => setCostOpen(false)} />
        </div>
      )}

      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <div role="tablist" aria-label="Харах хэлбэр" className="flex rounded-full bg-ink/[0.05] p-0.5">
          {[
            { id: false, label: "Жагсаалт" },
            { id: true, label: "Самбар" },
          ].map((t) => (
            <button
              key={t.label}
              type="button"
              role="tab"
              aria-selected={board === t.id}
              onClick={() => setBoard(t.id)}
              className={`rounded-full px-4 py-1.5 text-sm focus-visible:outline-2 focus-visible:outline-brand ${
                board === t.id ? "bg-paper font-semibold shadow-sm" : "text-ink/70 hover:text-ink"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
        {!board && (
          <div role="radiogroup" aria-label="Төлөвөөр шүүх" className="flex flex-wrap gap-1">
            {filters.map((f) => (
              <button
                key={f.id}
                type="button"
                role="radio"
                aria-checked={filter === f.id}
                onClick={() => setFilter(f.id)}
                className={`rounded-full px-3.5 py-1.5 text-sm focus-visible:outline-2 focus-visible:outline-brand ${filter === f.id ? "bg-brand/10 font-semibold text-brand" : "text-ink/70 hover:bg-ink/5"}`}
              >
                {f.label} <span className="tabular">{f.n}</span>
              </button>
            ))}
          </div>
        )}
        {!board && rows.length > SEARCH_FROM && (
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Бараа эсвэл код хайх"
            placeholder="Бараа, код хайх"
            className="w-44 rounded-full border border-ink/20 bg-paper px-4 py-1.5 text-sm placeholder:text-ink/55 focus:border-brand focus:outline-2 focus:outline-brand/25"
          />
        )}
        <div className="flex flex-wrap gap-2 sm:ml-auto">
          {questions.length > 0 && !allSent && next !== write && (
            <button type="button" onClick={write.run} className={outline}>
              {write.label} <span className="tabular">{questions.length}</span>
            </button>
          )}
          {sent && questions.length > 0 && next !== read && (
            <button type="button" onClick={read.run} className={outline}>
              {read.label}
            </button>
          )}
          <button type="button" onClick={copyCodes} disabled={!batch.complete} className={outline}>
            {copied ? "Хуулсан" : "Код хуулах"}
          </button>
          <button type="button" onClick={() => window.print()} disabled={!batch.complete} className={outline}>
            Тайлан хэвлэх
          </button>
        </div>
      </div>

      {board ? (
        <Dashboard
          rows={rows}
          costs={costs}
          total={total}
          border={border}
          packing={packing}
          onPacking={onPacking}
          onOpen={openInList}
          onCost={() => setCostOpen(true)}
        />
      ) : (
        <div className="rounded-3xl bg-ink/[0.03] p-2">
          <div aria-hidden className={`${GOODS_GRID} px-4 pt-1.5 pb-2.5 text-xs text-ink/65 max-lg:hidden md:px-5`}>
            <span>#</span>
            <span>Бараа</span>
            <span>БТКУС код</span>
            <span>Татвар (ойролцоо)</span>
            <span>Төлөв</span>
          </div>
          <ol className="overflow-hidden rounded-2xl bg-paper">
            {shown.map(({ row: r, index: i }) => (
              <GoodsItem
                key={i}
                i={i}
                r={r}
                cost={costs[i]}
                currency={settings.currency}
                editCost={costOpen}
                open={!!open[i]}
                onToggle={() => setOpen((prev) => ({ ...prev, [i]: !prev[i] }))}
                onAsk={() => ask(i)}
                onNat={(code) => setRow(i, (row) => pickNat(row, code))}
                onCode={(hs6) => setRow(i, (row) => pickCode(row, hs6))}
                onTyped={({ cand, nat }) => setRow(i, (row) => pickTyped(row, cand, nat))}
                onSenior={(to) => setRow(i, (row) => ({ ...row, state: to ? "senior" : "check" }))}
                onQty={(v) => setRow(i, (row) => ({ ...row, declQty: v }))}
                onValue={(v) => setRow(i, (row) => ({ ...row, value: v }))}
                onOrigin={(v) => setRow(i, (row) => ({ ...row, origin: v }))}
              />
            ))}
            {shown.length === 0 && <li className="px-4 py-10 text-center text-sm text-ink/65">Олдсонгүй.</li>}
          </ol>
        </div>
      )}

      {report}
    </section>
  );
}
