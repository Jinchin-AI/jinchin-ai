import { useEffect, useState } from "react";
import { askOf } from "@/lib/ask";
import { FLAG_LABEL } from "@/lib/border";
import { formatCode, formatNatCode } from "@/lib/hs";
import { escalation } from "@/lib/roles";
import { borderRival, codeFlags, codeName, type Row } from "@/lib/rows";
import type { TypedCode } from "@/lib/typed-code";
import { Answering, ClarifyError, type ClarifyFailure } from "../clarify-steps";
import { ArrowIcon } from "../icons";
import { useMe } from "../use-me";
import { CodePicker, Why } from "./row-parts";
import { outline } from "./styles";

export type Done = { index: number; text: string };

const block =
  "flex min-h-16 flex-col justify-center gap-1 rounded-2xl border px-5 py-4 text-left transition-colors outline-offset-2 disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-brand";
const quiet = `${block} border-brand/40 bg-paper text-brand hover:bg-brand hover:text-on-brand`;
const solid = `${block} border-brand bg-brand text-on-brand hover:bg-brand-strong`;
const link = "text-sm text-ink/65 underline-offset-4 hover:text-ink hover:underline disabled:opacity-50";

/** One question about one product, with nothing else to decide on the screen. */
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

  const picks: { key: string; label: string; note?: string; run: () => void; main?: boolean }[] = !ask
    ? []
    : ask.kind === "fact"
      ? ask.options.map((o) => ({ key: o, label: o, run: () => onReply(o) }))
      : ask.kind === "nat"
        ? [...ask.options, ...(more ? ask.rest : [])].map((x) => ({ key: x.code, label: x.mn, note: formatNatCode(x.code), run: () => onNat(x.code) }))
        : ask.kind === "code"
          ? ask.options.map(({ code, who }) => {
              const flags = borderRival(r.result, r.code, r.nat) ? codeFlags(r.result, code, code === r.code ? r.nat : null).map((f) => FLAG_LABEL[f]) : [];
              return {
                key: code,
                label: codeName({ ...r, code, nat: code === r.code ? r.nat : null }),
                note: [formatCode(code), who === "AI" ? "AI-ийн санал" : who !== "Хайлт" && who, ...flags].filter(Boolean).join(" · "),
                run: () => (code === r.code ? onConfirm() : onCode(code)),
                main: code === r.code,
              };
            })
          : ask.kind === "confirm"
            ? [{ key: "ok", label: "Зөв", note: `${r.nat ? formatNatCode(r.nat) : formatCode(r.code)} · ${codeName(r)}`, run: onConfirm, main: true }]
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

  return (
    <section aria-label="Асуулт" className="mx-auto flex w-full max-w-[760px] flex-col gap-4 md:pt-6">
      <div className="flex items-center gap-4 text-sm text-ink/65">
        <p className="tabular font-semibold">
          <span className="sr-only">Асуулт </span>
          {n} / {total}
        </p>
        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-ink/10" aria-hidden>
          <div className="h-full rounded-full bg-brand transition-[width] duration-500" style={{ width: `${(100 * (n - 1)) / total}%` }} />
        </div>
        <button type="button" onClick={onAll} className={link}>
          Бүх бараа
        </button>
      </div>

      <div key={`${i}:${ask.title}`} className="anim-row-in flex flex-col rounded-3xl bg-ink/[0.03] px-5 py-7 md:px-9 md:py-9">
        <p className="text-[15px] leading-snug break-words text-ink/70">{r.source}</p>
        <h1 className={`mt-1.5 font-bold text-balance break-words ${ask.title.length > 110 ? "text-lg" : "text-xl md:text-2xl"} leading-snug`}>{ask.title}</h1>
        {why && <p className="mt-2 text-sm text-ink/70">{why}</p>}

        {picks.length > 0 && (
          <div className={`mt-6 grid gap-2.5 ${picks.length === 3 && picks.every((p) => p.label.length < 30) ? "sm:grid-cols-3" : picks.length > 1 ? "sm:grid-cols-2" : ""}`}>
            {picks.map((p) => (
              <button key={p.key} type="button" disabled={busy !== null} aria-pressed={busy === p.label || undefined} onClick={p.run} className={p.main || busy === p.label ? solid : quiet}>
                <span className="leading-snug font-semibold break-words">{p.label}</span>
                {p.note && <span className="tabular text-[13px] opacity-85">{p.note}</span>}
              </button>
            ))}
          </div>
        )}

        {ask.kind === "fact" && (
          <form
            className={`relative ${picks.length > 0 ? "mt-2.5" : "mt-6"}`}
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
              placeholder={ask.options.length ? "Өөр хариулт" : "Хариултаа бичнэ үү"}
              className="w-full rounded-2xl border border-ink/20 bg-paper py-3.5 pr-14 pl-5 text-[15px] placeholder:text-ink/55 focus:border-brand focus:outline-2 focus:outline-brand/25"
            />
            {own.trim() && busy === null && (
              <button type="submit" aria-label="Хариулах" className="absolute top-1/2 right-2 flex size-9 -translate-y-1/2 items-center justify-center rounded-full bg-brand text-on-brand hover:bg-brand-strong">
                <ArrowIcon />
              </button>
            )}
          </form>
        )}

        {((another && more) || ask.kind === "pick") && (
          <div className="mt-4 text-sm">
            <CodePicker r={r} i={i} onCode={onCode} onTyped={onTyped} />
          </div>
        )}

        <div className="mt-4 empty:hidden">
          {busy !== null && <Answering answer={busy} />}
          {busy === null && error && <ClarifyError failure={error} onRetry={() => onReply(error.answer)} />}
        </div>

        <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-3">
          {onSupplier && (
            <button type="button" disabled={busy !== null} onClick={onSupplier} className={outline}>
              Нийлүүлэгчээс асуух
            </button>
          )}
          {esc && (
            <button type="button" disabled={busy !== null} onClick={onSenior} className={outline}>
              {esc.label}
            </button>
          )}
          {!more && (another || (ask.kind === "nat" && ask.rest.length > 0)) && (
            <button type="button" disabled={busy !== null} onClick={() => setMore(true)} className={link}>
              Өөр код
            </button>
          )}
        </div>

        <details className="mt-6 border-t border-ink/10 pt-4 text-sm">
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
            <button type="button" onClick={onUndo} disabled={busy !== null} className="font-semibold text-brand underline-offset-4 hover:underline disabled:opacity-50">
              Буцаах
            </button>
          </p>
        )}
      </div>
    </section>
  );
}
