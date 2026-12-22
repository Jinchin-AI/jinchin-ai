import Link from "next/link";
import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { canRetry, errorText } from "@/lib/api";
import { askOf, askQueue, nextAsk, tally } from "@/lib/ask";
import type { Batch } from "@/lib/batch";
import { rowCosts, sumCosts, type CostSettings } from "@/lib/cost";
import { buildWorkbook, type Source } from "@/lib/declaration";
import { forServer, saveDecisions } from "@/lib/decisions";
import { toSave, type Unsaved } from "@/lib/export-history";
import type { Saved } from "@/lib/draft";
import { formatCode, formatNatCode } from "@/lib/hs";
import { factOf, openQuestions, type Sent } from "@/lib/supplier-letter";
import type { PackLine, Packing } from "@/lib/packing";
import { readiness } from "@/lib/readiness";
import type { Shipped } from "@/lib/draft";
import { shipmentLines } from "@/lib/export-history";
import { sendShipment } from "@/lib/shipment";
import { can, checkerOf } from "@/lib/roles";
import { confirmRow, declQuantity, pickCode, pickNat, pickTyped, STATE_LABEL, type Row } from "@/lib/rows";
import type { ClarifyFailure } from "../clarify-steps";
import { AskScreen, type Done } from "./ask";
import { useFx } from "../cost-fields";
import { CostPanel } from "./cost-panel";
import { Dashboard } from "./dashboard";
import { GOODS_GRID, GoodsItem } from "./goods-item";
import { Overview, took } from "./overview";
import { ReadinessRings } from "./readiness-rings";
import { Report } from "./report";
import { ExportStatus, IncompleteNotice, type ExcelMessage, type HistoryState } from "./results-notices";
import { outline, pill } from "./styles";
import { SaveTarget } from "./save-target";
import { SubmitDialog } from "./submit-dialog";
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
  shipId,
  shipped,
  setShipped,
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
  shipId: string | null;
  /** What the company already has of this invoice. */
  shipped: Shipped;
  setShipped: Dispatch<SetStateAction<Shipped>>;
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
  /** A client or sales cannot approve: for them this page is a draft until they send it to a declarant (SubmitDialog). */
  const sends = !!me && !can(me.role, "approve");
  const isSent = sends && shipped.sent;
  const [submitting, setSubmitting] = useState(false);
  /** Who settles what this person hands on (see escalation in roles.ts). */
  const checker = me && (me.role === "client" || me.role === "sales") ? "мэдүүлэгч шалгана" : "ахлах хянана";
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
  /** Codes are only a part: products whose quantity, value or weight is still missing. */
  const lacking = border.total - border.ready;
  const noQty = rows.flatMap((r, i) => (declQuantity(r).needsInput ? [i] : []));
  /** To the first empty quantity, or to the dashboard, which lists everything else. */
  function fillIn() {
    if (noQty.length === 0) return setBoard(true);
    setBoard(false);
    setFilter("all");
    setQuery("");
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        const goods = document.getElementById(`goods-${noQty[0]}`);
        goods?.scrollIntoView({ block: "center" });
        goods?.querySelector<HTMLInputElement>("input[inputmode=decimal]")?.focus({ preventScroll: true });
      }),
    );
  }
  /** Codes the AI settled by itself. */
  const auto = rows.filter((r) => r.auto).length;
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

  /** Saves without the Excel file. */
  async function saveOnly(ship = true) {
    if (!batch.complete || lock.current) return;
    lock.current = true;
    setExcel(null);
    await saveHistory(toSave(rows, saved, unsaved), ship);
    lock.current = false;
  }

  async function retrySave() {
    if (lock.current) return;
    lock.current = true;
    await saveHistory(unsaved, !(history.state === "error" && history.loose));
    lock.current = false;
  }

  async function downloadAndSave() {
    setExporting(true);
    setExcel(null);
    try {
      const { blob, fileName, keptOriginal } = await buildWorkbook(sourceData, rows, { settings, fx }, me ? checkerOf(me.role) : undefined);
      download(fileName, blob);
      const copied = /\.xlsx$/i.test(sourceData.file?.name ?? "") && !keptOriginal ? " Эх файлыг хэвээр нь хадгалж чадаагүй тул нэхэмжлэхийг шинэ хуудсанд хуулсан." : "";
      setExcel({ ok: true, text: `Excel татлаа.${copied}`, file: true });
    } catch {
      setExcel({ ok: false, text: "Excel файл үүсгэж чадсангүй." });
      return;
    } finally {
      setExporting(false);
    }
    // Downloading is not sending: a client's codes go nowhere until they say so.
    if (sends) return;
    if (!me) return setHistory({ state: "error", message: "Таны эрхийг шалгаж чадсангүй. Хуудсаа дахин ачаална уу." });
    await saveHistory(toSave(rows, saved, unsaved));
  }

  /** Keep a history of what the clerk exported. After an error the same rows, with the same ids, are sent again. */
  async function saveHistory(list: Unsaved[], ship = true) {
    setUnsaved(list);
    setHistory({ state: "saving" });
    const ids = { ...shipped.ids, ...Object.fromEntries(list.map((u) => [u.index, u.decision.id])) };
    try {
      await saveDecisions(list.map((u) => u.decision));
      setSaved((prev) => ({ ...prev, ...Object.fromEntries(list.map((u) => [u.index, u.sig])) }));
      setShipped((prev) => ({ ...prev, ids }));
      setUnsaved([]);
    } catch (e) {
      setHistory({ state: "error", loose: !ship, message: e instanceof Error ? e.message : String(e) });
      return;
    }
    if (!ship) return setHistory({ state: "saved", loose: true });
    // Then the shipment, which the whole company follows on «Ачаа»: names and codes, never prices.
    try {
      const { into, name, clientId } = shipped.target ?? {};
      if (shipId) await sendShipment({ id: shipId, name: name?.trim() || source, lines: shipmentLines(rows, ids), into, ...(into ? {} : { clientId }) });
      setShipped((prev) => ({ ...prev, sent: true }));
      setHistory({ state: "saved" });
    } catch (e) {
      setHistory({ state: "error", shipment: true, message: e instanceof Error ? e.message : String(e) });
    }
  }

  // The last step differs by role, so it waits until the role is known instead of showing the wrong one.
  const roleKnown = me !== undefined;
  /** Sends the whole invoice at once; what is still open goes to the declarant to decide. Null, or why it failed. */
  async function submit(name: string, note: string): Promise<string | null> {
    if (lock.current || !shipId) return "Дахин оролдоно уу.";
    lock.current = true;
    const all = rows.map((r) => (r.state === "check" ? { ...r, state: "senior" as const } : r));
    // After an error the same rows keep their ids, so nothing is sent twice.
    const list = toSave(all, saved, unsaved);
    setUnsaved(list);
    const ids = { ...shipped.ids, ...Object.fromEntries(list.map((u) => [u.index, u.decision.id])) };
    try {
      await sendShipment({ id: shipId, name, lines: shipmentLines(all, ids), rows: forServer(list.map((u) => u.decision)), note });
    } catch (e) {
      return e instanceof Error ? e.message : String(e);
    } finally {
      lock.current = false;
    }
    all.forEach((r, i) => r !== rows[i] && setRow(i, () => r));
    setSaved((prev) => ({ ...prev, ...Object.fromEntries(list.map((u) => [u.index, u.sig])) }));
    setShipped({ ids, sent: true });
    setUnsaved([]);
    setHistory({ state: "saved" });
    return null;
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
      {submitting && <SubmitDialog rows={rows} source={source} onSend={submit} onClose={() => setSubmitting(false)} />}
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
  const report = batch.complete && <Report source={source} rows={rows} costs={costs} settings={settings} fx={fx} checker={me ? checkerOf(me.role) : undefined} />;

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
          onSenior={() => settle(current, (r) => ({ ...r, state: "senior" }), `${current + 1}-р барааг ${checker}.`)}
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
  const excelOut = { label: working ? "Бэлдэж байна…" : sends ? "Excel татах" : "Мэдүүлгийн Excel татах", run: exportExcel };
  const sendOut = { label: "Мэдүүлэгчид илгээх", run: () => setSubmitting(true) };
  /** The one next step. */
  const next = mine > 0 ? { label: "Хариулах", run: () => ask(null) } : sends ? sendOut : supplier === 0 ? excelOut : allSent ? read : write;
  const nextBusy = next === excelOut && working;
  const title = !batch.complete
    ? `${batch.done} / ${batch.total} бараа`
    : isSent
      ? "Мэдүүлэгчид илгээлээ"
      : mine > 0
        ? `${mine} асуулт үлдлээ`
        : sends
          ? "Илгээхэд бэлэн"
          : supplier > 0
        ? allSent
          ? "Нийлүүлэгчийн хариуг хүлээж байна"
          : `${supplier} асуултыг нийлүүлэгчээс асууна`
        : senior > 0
          ? `${ready} код бэлэн, ${senior} барааг ${checker}`
          : lacking === 0
            ? "Мэдүүлэхэд бэлэн"
            : border.codes < border.total
              ? `${border.total - border.codes} барааны 8 оронтой код дутуу`
              : `Код бэлэн. ${noQty.length || lacking} барааны ${noQty.length ? "тоо хэмжээ" : "мэдээлэл"} дутуу`;

  const filters = [
    { id: "all", label: "Бүгд", n: rows.length },
    { id: "check", label: STATE_LABEL.check, n: rows.length - ready },
    { id: "ready", label: STATE_LABEL.ready, n: ready },
  ] as const;

  return (
    <section aria-label="Үр дүн" className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-x-8 gap-y-6 px-1 md:pt-4">
        <div className="flex min-w-0 flex-[1_1_360px] flex-col gap-3">
          <p className="anim-rise flex min-w-0 flex-wrap gap-x-1.5 text-sm text-ink/65">
            <span className="truncate">{source}</span>
            {batch.complete && auto > 0 && (
              <span>
                · AI {took(seconds)} {auto} кодыг шууд бэлэн болгосон
              </span>
            )}
          </p>
          <h1 className="anim-rise text-[clamp(30px,4vw,44px)] leading-[1.08] font-bold tracking-[-0.04em] text-balance" style={{ animationDelay: "60ms" }}>
            {title}
          </h1>
          {sends && batch.complete && (
            <p className="anim-rise text-[15px] text-ink/70" style={{ animationDelay: "90ms" }}>
              {isSent ? "Кодууд мэдүүлэгч шалгасны дараа эцэслэгдэнэ." : "Энэ бол AI-ийн урьдчилсан үр дүн. Мэдүүлэгчид илгээх хүртэл зөвхөн танд харагдана."}
            </p>
          )}
          <div className="anim-rise mt-1.5 flex flex-wrap items-center gap-2" style={{ animationDelay: "120ms" }}>
            {batch.complete && isSent && (
              <Link href={`/shipments/${shipId}`} className={`${pill} px-6 py-3 text-[15px] bg-brand text-on-brand hover:bg-brand-strong`}>
                Явцыг харах
              </Link>
            )}
            {batch.complete && roleKnown && !isSent && (
              <button type="button" onClick={next.run} disabled={nextBusy} className={`${pill} px-6 py-3 text-[15px] bg-brand text-on-brand hover:bg-brand-strong`}>
                {next.label}
              </button>
            )}
            {batch.complete && sends && !isSent && next !== sendOut && (
              <button type="button" onClick={sendOut.run} className={`${pill} px-6 py-3 text-[15px] bg-brand/10 text-brand-strong hover:bg-brand/15`}>
                {sendOut.label}
              </button>
            )}
            {batch.complete && roleKnown && next !== excelOut && (
              <button type="button" onClick={excelOut.run} disabled={working} className={`${pill} px-6 py-3 text-[15px] bg-brand/10 text-brand-strong hover:bg-brand/15`}>
                {excelOut.label}
              </button>
            )}
            {batch.complete && !isSent && mine === 0 && lacking > 0 && (
              <button type="button" onClick={fillIn} className={`${pill} px-6 py-3 text-[15px] border border-ink/20 bg-paper hover:bg-ink/5`}>
                Дутууг нөхөх
              </button>
            )}
            {/* A declarant can keep what is settled without a declaration file or a shipment, e.g. for one product. */}
            {batch.complete && roleKnown && !!me && !sends && !shipped.sent && toSave(rows, saved, unsaved).length > 0 && (
              <button type="button" onClick={() => saveOnly(false)} disabled={working} className={`${pill} px-6 py-3 text-[15px] border border-ink/20 bg-paper hover:bg-ink/5`}>
                {history.state === "saving" ? "Хадгалж байна…" : "Түүхэнд хадгалах"}
              </button>
            )}
            <button type="button" onClick={onNew} className="rounded-full px-3 py-3 text-[15px] text-ink/65 outline-offset-2 hover:text-ink focus-visible:outline-2 focus-visible:outline-brand">
              Шинэ нэхэмжлэх
            </button>
          </div>
        </div>
        {batch.complete && <ReadinessRings border={border} onOpen={() => setBoard(true)} />}
      </div>

      {dialogs}
      {!batch.complete && <IncompleteNotice batch={batch} warning={warning} onRetry={onRetry} />}
      <ExportStatus excel={excel} history={history} onRetry={retrySave} onNew={onNew} />
      {me && can(me.role, "approve") && batch.complete && (
        <SaveTarget
          target={shipped.target ?? {}}
          setTarget={(target) => setShipped((prev) => ({ ...prev, target }))}
          name={source}
          shipId={shipId}
          saved={shipped.sent}
          busy={working}
          onSave={() => saveOnly()}
        />
      )}
      <Overview rows={rows} total={total} costOpen={costOpen} onCost={() => setCostOpen((v) => !v)} />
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
                className={`rounded-full px-3.5 py-1.5 text-sm focus-visible:outline-2 focus-visible:outline-brand ${filter === f.id ? "bg-brand/10 font-semibold text-brand-strong" : "text-ink/70 hover:bg-ink/5"}`}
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
            className="w-44 rounded-full border border-ink/20 bg-paper px-4 py-1.5 text-sm placeholder:text-ink/65 focus:border-brand focus:outline-2 focus:outline-brand/25"
          />
        )}
        <div className="flex flex-wrap gap-2 sm:ml-auto">
          {questions.length > 0 && !isSent && !allSent && next !== write && (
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
                onReason={(why) => setRow(i, (row) => ({ ...row, why }))}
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
