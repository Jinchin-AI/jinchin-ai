import { useEffect, useState } from "react";
import { askOf, askQueue } from "@/lib/ask";
import { FLAG_LABEL } from "@/lib/border";
import { formatCode, formatNatCode } from "@/lib/hs";
import { borderRival, codeFlags, codeName, type Row } from "@/lib/rows";
import type { TypedCode } from "@/lib/typed-code";
import { Answering, ClarifyError, type ClarifyFailure } from "../clarify-steps";
import { CodePicker, Why } from "./row-parts";
import { pill } from "./styles";

export type Done = { index: number; text: string };

/** A long question gets smaller letters, so it still fits the screen. */
function titleSize(text: string): string {
  if (text.length > 110) return "text-lg";
  if (text.length > 60) return "text-xl md:text-[22px]";
  return "text-[22px] md:text-[26px]";
}

const block =
  "flex min-h-20 flex-col justify-between gap-2 rounded-2xl border px-5 py-4 text-left transition-colors outline-offset-2 disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-brand";
const quiet = `${block} border-brand/40 bg-paper text-brand hover:bg-brand hover:text-on-brand`;
const solid = `${block} border-brand bg-brand text-on-brand hover:bg-brand-strong`;
const link = "text-ink/70 underline-offset-4 hover:text-ink hover:underline disabled:opacity-50";

/** One question about one product, with nothing else to decide on the screen. */
export function AskScreen({ rows, i, busy, error, done, onGo, onReply, onConfirm, onNat, onCode, onTyped, onSupplier, onSenior, onUndo, onAll }: {
  rows: Row[];
  i: number;
  /** The answer being processed. */
  busy: string | null;
  error?: ClarifyFailure | null;
  /** What was settled just before this question. */
  done: Done | null;
  onGo: (i: number) => void;
  onReply: (answer: string) => void;
  onConfirm: () => void;
  onNat: (code: string) => void;
  onCode: (hs6: string) => void;
  onTyped: (c: TypedCode) => void;
  onSupplier: () => void;
  onSenior: () => void;
  onUndo: () => void;
  onAll: () => void;
}) {
  const r = rows[i];
  const ask = askOf(r);
  const [own, setOwn] = useState("");
  const [allNats, setAllNats] = useState(false);

  const picks: { key: string; label: string; note?: string; run: () => void; main?: boolean }[] = !ask
    ? []
    : ask.kind === "fact"
      ? ask.options.map((o) => ({ key: o, label: o, run: () => onReply(o) }))
      : ask.kind === "nat"
        ? [...ask.options, ...(allNats ? ask.rest : [])].map((n) => ({ key: n.code, label: n.mn, note: formatNatCode(n.code), run: () => onNat(n.code) }))
        : ask.kind === "code"
          ? ask.options.map(({ code, who }) => {
              const flags = borderRival(r.result, r.code, r.nat) ? codeFlags(r.result, code, code === r.code ? r.nat : null).map((f) => FLAG_LABEL[f]) : [];
              return {
                key: code,
                label: codeName({ ...r, code, nat: code === r.code ? r.nat : null }),
                note: [formatCode(code), who === "AI" ? "AI-ийн санал" : who, ...flags].join(" · "),
                run: () => (code === r.code ? onConfirm() : onCode(code)),
                main: code === r.code,
              };
            })
          : ask.kind === "confirm"
            ? [{ key: "ok", label: "Зөв, батлах", note: `${r.nat ? formatNatCode(r.nat) : formatCode(r.code)} · ${codeName(r)}`, run: onConfirm, main: true }]
            : [];

  // Keys 1-9 pick an answer, unless the clerk is typing.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (busy || e.ctrlKey || e.metaKey || e.altKey || (e.target as HTMLElement).closest?.("input, select, textarea, dialog")) return;
      picks[Number(e.key) - 1]?.run();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  });

  if (!ask) return null;
  const small = picks.length > 4 || picks.some((p) => p.label.length > 70);

  return (
    <section aria-label="Асуулт" className="flex flex-col gap-3 rounded-3xl bg-ink/[0.03] p-3 md:p-4">
      <Strip rows={rows} current={i} onGo={onGo} />

      <div className="px-2 text-sm empty:-mb-3" aria-live="polite">
        {done && (
          <p className="anim-fade-in flex flex-wrap gap-x-3">
            <span className="font-semibold text-brand">{done.text}</span>
            <button type="button" onClick={onUndo} className={link}>
              Өөрчлөлтийг буцаах
            </button>
          </p>
        )}
      </div>

      <div key={`${i}:${ask.title}`} className="anim-row-in flex flex-col rounded-2xl bg-paper px-5 py-6 md:px-8 md:py-8">
        <p className="text-[15px] leading-snug break-words text-ink/70">{r.source}</p>
        <h2 className={`mt-1.5 max-w-[42ch] font-bold text-balance break-words ${titleSize(ask.title)} leading-snug`}>{ask.title}</h2>
        {ask.why && <p className="mt-2 max-w-[70ch] text-[15px] leading-relaxed text-ink/70">{ask.why}</p>}

        <div className={`mt-6 grid gap-2.5 ${small ? "md:grid-cols-2" : picks.length === 3 ? "md:grid-cols-3" : picks.length > 1 ? "sm:grid-cols-2" : ""}`}>
          {picks.map((p, n) => (
            <button key={p.key} type="button" disabled={busy !== null} aria-pressed={busy === p.label || undefined} onClick={p.run} className={`${p.main || busy === p.label ? solid : quiet}`}>
              <span className={`font-semibold break-words leading-snug ${small ? "text-[15px]" : "text-[17px]"}`}>{p.label}</span>
              <span className="flex w-full items-baseline justify-between gap-3 text-[13px]">
                <span className="tabular">{p.note}</span>
                {picks.length > 1 && n < 9 && (
                  <kbd className="font-sans text-sm opacity-60 max-md:hidden" aria-hidden>
                    {n + 1}
                  </kbd>
                )}
              </span>
            </button>
          ))}
        </div>
        {ask.kind === "nat" && !allNats && ask.rest.length > 0 && (
          <button type="button" onClick={() => setAllNats(true)} className={`${link} mt-4 self-start text-[15px]`}>
            Бусад {ask.rest.length} кодыг харах
          </button>
        )}

        {ask.kind === "fact" && (
          <form
            className="mt-4 flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (own.trim()) onReply(own);
            }}
          >
            <input
              value={own}
              onChange={(e) => setOwn(e.target.value)}
              disabled={busy !== null}
              aria-label="Өөр хариулт"
              placeholder={ask.options.length ? "Өөр хариулт бичих" : "Хариултаа бичнэ үү"}
              className="min-w-0 flex-1 rounded-full border border-ink/20 bg-paper px-[18px] py-2.5 text-[15px] placeholder:text-ink/45 focus:border-brand focus:outline-2 focus:outline-brand/25"
            />
            <button type="submit" disabled={busy !== null || !own.trim()} className={`${pill} bg-brand text-on-brand hover:bg-brand-strong`}>
              Хариулах
            </button>
          </form>
        )}
        <div className="mt-3 min-h-6">
          {busy !== null && <Answering answer={busy} />}
          {busy === null && error && <ClarifyError failure={error} onRetry={() => onReply(error.answer)} />}
        </div>

        <details className="mt-2 text-sm" key={`d${i}`} open={ask.kind === "pick" || undefined}>
          <summary className="cursor-pointer text-ink/75">
            Одоогийн код: <span className="tabular font-semibold text-ink">{r.nat ? formatNatCode(r.nat) : formatCode(r.code)}</span>. Үндэслэл харах, код солих
          </summary>
          <div className="mt-3 flex max-w-[80ch] flex-col gap-4 border-l-2 border-ink/15 pl-5">
            <Why row={r} />
            <CodePicker r={r} i={i} onCode={onCode} onTyped={onTyped} />
          </div>
        </details>
      </div>

      <div className="flex flex-wrap justify-between gap-x-6 gap-y-2 px-2 py-1 text-sm">
        <div className="flex flex-wrap gap-x-6 gap-y-2">
          {(ask.kind === "fact" || ask.kind === "nat") && (
            <button type="button" disabled={busy !== null} onClick={onSupplier} className="font-semibold text-brand underline-offset-4 hover:underline disabled:opacity-50">
              Мэдэхгүй, нийлүүлэгчээс асууя
            </button>
          )}
          <button type="button" disabled={busy !== null} onClick={onSenior} className={link}>
            Ахлахаар хянуулах
          </button>
        </div>
        <button type="button" onClick={onAll} className={link}>
          Бүх барааг харах
        </button>
      </div>
    </section>
  );
}

const MANY = 40;

/** One cell per product. A long invoice gets a count instead. */
function Strip({ rows, current, onGo }: { rows: Row[]; current: number; onGo: (i: number) => void }) {
  if (rows.length > MANY)
    return (
      <p className="tabular px-2 text-sm text-ink/70">
        {current + 1}-р бараа, нийт {rows.length}. {askQueue(rows).length} асуулт үлдсэн
      </p>
    );
  return (
    <ol aria-label="Бараанууд" className="grid gap-1" style={{ gridTemplateColumns: `repeat(${rows.length}, minmax(0, 1fr))` }}>
      {rows.map((r, i) => {
        const open = r.state === "check";
        const look = i === current ? "bg-brand font-semibold text-on-brand" : r.state === "ready" ? "bg-brand/10 text-brand" : "bg-ink/[0.07] text-ink/70";
        return (
          <li key={i}>
            <button
              type="button"
              disabled={!open || i === current}
              aria-current={i === current ? "step" : undefined}
              aria-label={`${i + 1}-р бараа${r.state === "ready" ? ", бэлэн" : ""}`}
              title={r.source}
              onClick={() => onGo(i)}
              className={`tabular h-7 w-full rounded-full text-xs transition-colors duration-500 ${look} enabled:hover:bg-ink/20`}
            >
              <span className={rows.length > 20 ? "max-sm:hidden" : ""}>{i + 1}</span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}
