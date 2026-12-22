import { useEffect, useState } from "react";
import { askOf, forkRoot } from "@/lib/ask";
import { FLAG_LABEL } from "@/lib/border";
import { formatCode, formatNatCode } from "@/lib/hs";
import { escalation } from "@/lib/roles";
import { borderRival, codeFlags, codeName, type Row } from "@/lib/rows";
import type { TypedCode } from "@/lib/typed-code";
import { Answering, ClarifyError, type ClarifyFailure } from "../clarify-steps";
import { ArrowIcon } from "../icons";
import { useMe } from "../use-me";
import { CodePicker, Why } from "./row-parts";

export type Done = { index: number; text: string };

const action =
  "inline-flex min-h-10 items-center gap-2 rounded-full text-[15px] outline-offset-2 transition-colors disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-brand";
const link = "text-[15px] text-ink/65 underline-offset-4 hover:text-ink hover:underline disabled:opacity-50";

type Pick = { key: string; label: string; /** The code this answer leads to. */ code?: string; note?: string; run: () => void; main?: boolean };

/** Dots for a short round of questions, a bar for a long one. */
function Progress({ n, total }: { n: number; total: number }) {
  if (total > 12)
    return (
      <span aria-hidden className="h-1 w-28 overflow-hidden rounded-full bg-ink/10">
        <span className="block h-full rounded-full bg-brand transition-[width] duration-500" style={{ width: `${(100 * n) / total}%` }} />
      </span>
    );
  return (
    <span aria-hidden className="flex gap-1.5">
      {Array.from({ length: total }, (_, k) => (
        <span key={k} className={`h-1 w-6 rounded-full transition-colors duration-500 ${k < n ? "bg-brand" : "bg-ink/10"}`} />
      ))}
    </span>
  );
}

/** One question about one product. The answers hang from the tariff level they share, each with the code it leads to. */
export function AskScreen({ r, i, n, total, busy, error, done, onReply, onConfirm, onNat, onCode, onTyped, onSupplier, onSenior, onUndo, onAll }: {
  r: Row;
  i: number;
  /** This is question `n` of `total`. */
  n: number;
  total: number;
  /** The answer being processed. */
  busy: string | null;
  error?: ClarifyFailure | null;
  /** What was settled just before this question. */
  done: Done | null;
  onReply: (answer: string) => void;
  onConfirm: () => void;
  onNat: (code: string) => void;
  onCode: (hs6: string) => void;
  onTyped: (c: TypedCode) => void;
  /** Null when the supplier cannot answer this one. */
  onSupplier: (() => void) | null;
  onSenior: () => void;
  onUndo: () => void;
  onAll: () => void;
}) {
  const ask = askOf(r);
  const [own, setOwn] = useState("");
  const [more, setMore] = useState(false);
  const me = useMe();
  const esc = me ? escalation(me.role) : null;

  const picks: Pick[] = !ask
    ? []
    : ask.kind === "fact"
      ? ask.options.map((o) => ({ key: o, label: o, run: () => onReply(o) }))
      : ask.kind === "nat"
        ? [...ask.options, ...(more ? ask.rest : [])].map((x) => ({ key: x.code, label: x.mn, code: formatNatCode(x.code), run: () => onNat(x.code) }))
        : ask.kind === "code"
          ? ask.options.map(({ code, who }) => {
              const flags = borderRival(r.result, r.code, r.nat) ? codeFlags(r.result, code, code === r.code ? r.nat : null).map((f) => FLAG_LABEL[f]) : [];
              return {
                key: code,
                label: codeName({ ...r, code, nat: code === r.code ? r.nat : null }),
                code: formatCode(code),
                note: [who === "AI" ? "AI-ийн санал" : who !== "Хайлт" && who, ...flags].filter(Boolean).join(" · ") || undefined,
                run: () => (code === r.code ? onConfirm() : onCode(code)),
                main: code === r.code,
              };
            })
          : ask.kind === "confirm"
            ? [{ key: "ok", label: "Зөв", code: r.nat ? formatNatCode(r.nat) : formatCode(r.code), note: codeName(r), run: onConfirm, main: true }]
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
  // "Is this code right?" needs a reason only when a supplier's or an earlier code differs.
  const why = ask.kind !== "confirm" || r.supplierHs || r.memory ? ask.why : null;
  const another = ask.kind === "code" || ask.kind === "confirm";
  const root = forkRoot(r, ask);
  // Two or three answers branch from the root; more stand in a plain grid under it.
  const forked = !!root && picks.length >= 2 && picks.length <= 3;
  const cols = picks.length === 3 ? "sm:grid-cols-3" : picks.length > 1 ? "sm:grid-cols-2" : "";
  const bar = `calc((100% - ${(picks.length - 1) * 12}px) / ${2 * picks.length})`;
  const left = total - n + 1;
  const waiting = busy !== null;

  return (
    <section aria-label="Асуулт" className="mx-auto flex w-full max-w-[820px] flex-col gap-5 md:pt-6">
      <div className="anim-rise flex flex-col gap-3">
        <h1 className="text-[clamp(26px,3.4vw,38px)] leading-[1.1] font-bold tracking-[-0.035em] text-balance">
          {left > 1 ? `${left} бараанд таны хариулт хэрэгтэй` : "Сүүлийн асуулт"}
        </h1>
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
          <p className="flex items-center gap-3 text-[14.5px] text-ink/65">
            <span className="tabular">
              Асуулт {n} / {total}
            </span>
            <Progress n={n} total={total} />
          </p>
          <button type="button" onClick={onAll} className={link}>
            Дараа хариулах
          </button>
        </div>
      </div>

      <div key={`${i}:${ask.title}`} aria-busy={waiting} className="anim-slide-in relative flex flex-col gap-4 overflow-hidden rounded-[28px] bg-paper px-[clamp(20px,4vw,36px)] py-8 shadow-[var(--shadow)] ring-1 ring-line">
        {/* While the AI thinks, a light runs along the top of the card. */}
        {waiting && (
          <span aria-hidden className="absolute inset-x-0 top-0 h-[3px] overflow-hidden">
            <span className="anim-sweep block h-full w-2/5 bg-gradient-to-r from-transparent via-brand to-transparent" />
          </span>
        )}
        <p className="text-sm break-words text-ink/65">
          <span className="tabular">{i + 1}</span> · {r.source}
        </p>
        <h2 className={`font-bold tracking-[-0.025em] text-balance break-words ${ask.title.length > 110 ? "text-lg leading-snug" : "text-[clamp(20px,2.4vw,26px)] leading-[1.3]"}`}>
          {ask.title}
        </h2>
        {why && <p className="text-[15px] leading-relaxed text-ink/65">{why}</p>}

        {picks.length > 0 && (
          <div className="mt-2 flex flex-col items-center">
            {root && (
              <>
                <span title={root.name || undefined} className="flex max-w-full items-center gap-2 rounded-full bg-ink/[0.05] px-4 py-2 text-sm">
                  <span className="shrink-0 text-ink/65">{root.level}</span>
                  <span className="tabular shrink-0 font-bold">{root.code}</span>
                  {root.name && <span className="min-w-0 truncate text-ink/65">{root.name}</span>}
                </span>
                <span aria-hidden className="h-[18px] w-px bg-ink/15" />
              </>
            )}
            <div className={`relative grid w-full gap-3 ${cols}`}>
              {forked && (
                // From the first column's centre to the last one's: half a column in from each side, gaps (12px) included.
                <span aria-hidden className="absolute top-0 h-px bg-ink/15 max-sm:hidden" style={{ left: bar, right: bar }} />
              )}
              {picks.map((p, k) => {
                const on = busy === p.label;
                return (
                  <div key={p.key} className={`group relative min-w-0 ${forked ? "sm:pt-[18px]" : ""}`}>
                    {forked && (
                      <span
                        aria-hidden
                        className={`absolute top-0 left-1/2 h-[18px] w-px -translate-x-1/2 transition-colors max-sm:hidden ${p.main || on ? "bg-brand" : "bg-ink/15 group-hover:bg-brand group-focus-within:bg-brand"}`}
                      />
                    )}
                    <button
                      type="button"
                      disabled={waiting}
                      aria-pressed={on || undefined}
                      onClick={p.run}
                      className={`flex h-full min-h-20 w-full flex-col items-start gap-1.5 rounded-[18px] px-4 py-3.5 text-left outline-offset-2 transition-[background-color,box-shadow,opacity] duration-300 focus-visible:outline-2 focus-visible:outline-brand disabled:cursor-wait ${
                        on
                          ? "bg-brand text-on-brand"
                          : p.main
                            ? "bg-brand/[0.07] shadow-[inset_0_0_0_1.5px_var(--brand)]"
                            : "bg-ink/[0.04] hover:shadow-[inset_0_0_0_1.5px_var(--brand)] disabled:opacity-35"
                      }`}
                    >
                      <span className="flex items-start gap-2.5">
                        {picks.length > 1 && (
                          <kbd className="tabular mt-px flex size-6 shrink-0 items-center justify-center rounded-[7px] bg-paper font-sans text-[12.5px] text-ink/65 shadow-[inset_0_0_0_1px_var(--line)]">
                            {k + 1}
                          </kbd>
                        )}
                        <span className="leading-snug font-semibold break-words">{p.label}</span>
                      </span>
                      {p.code && <span className={`tabular text-[15px] font-bold ${on ? "" : "text-brand"}`}>→ {p.code}</span>}
                      {p.note && <span className={`text-[13px] ${on ? "" : "text-ink/65"}`}>{p.note}</span>}
                    </button>
                  </div>
                );
              })}
            </div>
            {ask.kind === "fact" && root && <p className="mt-3 text-center text-[13px] text-ink/60">Хариултаас тань хамаарч код өөрчлөгдөж болно.</p>}
          </div>
        )}

        {ask.kind === "fact" && (
          <form
            className="relative"
            onSubmit={(e) => {
              e.preventDefault();
              if (own.trim()) onReply(own);
            }}
          >
            <input
              value={own}
              onChange={(e) => setOwn(e.target.value)}
              disabled={waiting}
              aria-label="Өөр хариулт"
              placeholder={ask.options.length ? "Өөр хариулт" : "Хариултаа бичнэ үү"}
              className="w-full rounded-2xl border border-ink/20 bg-paper py-3.5 pr-14 pl-5 text-[15px] placeholder:text-ink/55 focus:border-brand focus:outline-2 focus:outline-brand/25"
            />
            {own.trim() && !waiting && (
              <button type="submit" aria-label="Хариулах" className="absolute top-1/2 right-2 flex size-9 -translate-y-1/2 items-center justify-center rounded-full bg-brand text-on-brand hover:bg-brand-strong">
                <ArrowIcon />
              </button>
            )}
          </form>
        )}

        {((another && more) || ask.kind === "pick") && (
          <div className="text-sm">
            <CodePicker r={r} i={i} onCode={onCode} onTyped={onTyped} />
          </div>
        )}

        <div className="empty:hidden">
          {waiting && <Answering answer={busy} />}
          {!waiting && error && <ClarifyError failure={error} onRetry={() => onReply(error.answer)} />}
        </div>

        <div className="flex flex-wrap items-center gap-x-6 gap-y-1">
          {esc && (
            <button type="button" disabled={waiting} onClick={onSenior} className={`${action} font-semibold text-brand hover:text-brand-strong`}>
              {!esc.hint && (
                <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                  <path d="M12 19V5M5.5 11.5 12 5l6.5 6.5" />
                </svg>
              )}
              {esc.ask}
              {esc.hint && <span className="font-normal text-ink/60">· {esc.hint}</span>}
            </button>
          )}
          {onSupplier && (
            <button type="button" disabled={waiting} onClick={onSupplier} className={`${action} font-medium text-ink/70 hover:text-ink`}>
              <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden>
                <path d="M4 5h16v11H8.5L4 20z" />
              </svg>
              Нийлүүлэгчээс асуух
            </button>
          )}
          {!more && (another || (ask.kind === "nat" && ask.rest.length > 0)) && (
            <button type="button" disabled={waiting} onClick={() => setMore(true)} className={link}>
              Өөр код
            </button>
          )}
        </div>

        <details className="border-t border-line pt-4 text-sm">
          <summary className="cursor-pointer text-ink/75">
            AI-ийн санал <span className="tabular font-semibold text-ink">{r.nat ? formatNatCode(r.nat) : formatCode(r.code)}</span>, үндэслэлийг харах
          </summary>
          <div className="mt-3">
            <Why row={r} />
          </div>
        </details>
      </div>

      <div aria-live="polite" className="min-h-6 text-center text-sm">
        {done && (
          <p className="anim-fade-in flex flex-wrap justify-center gap-x-3">
            <span className="text-ink/65">{done.text}</span>
            <button type="button" onClick={onUndo} disabled={waiting} className="font-semibold text-brand underline-offset-4 hover:underline disabled:opacity-50">
              Буцаах
            </button>
          </p>
        )}
      </div>
    </section>
  );
}
