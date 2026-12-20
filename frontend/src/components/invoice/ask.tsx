import { useEffect, useState } from "react";
import { askOf, askQueue } from "@/lib/ask";
import { FLAG_LABEL } from "@/lib/border";
import { formatCode, formatNatCode } from "@/lib/hs";
import { borderRival, codeFlags, codeName, type Row } from "@/lib/rows";
import type { TypedCode } from "@/lib/typed-code";
import { Answering, ClarifyError, type ClarifyFailure } from "../clarify-steps";
import { CodePicker, Why } from "./row-parts";

export type Done = { index: number; text: string };

/** A long question gets smaller letters, so it still fits the screen. */
function titleSize(text: string): string {
  if (text.length > 110) return "text-[clamp(1.4rem,2.6vw,2rem)]";
  if (text.length > 60) return "text-[clamp(1.6rem,3.4vw,2.6rem)]";
  return "text-[clamp(1.9rem,4.4vw,3.5rem)]";
}

const block =
  "flex min-h-28 flex-col justify-between gap-3 px-6 py-5 text-left transition-colors disabled:opacity-50 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-ink";
const quiet = `${block} bg-wash text-on-wash hover:bg-brand hover:text-on-brand`;
const solid = `${block} bg-brand text-on-brand hover:bg-brand-strong`;
const link = "underline underline-offset-4 decoration-ink/30 hover:decoration-ink disabled:opacity-50";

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
    <section aria-label="Асуулт" className="flex flex-1 flex-col">
      <Strip rows={rows} current={i} onGo={onGo} />

      <div className="min-h-9 py-2 text-sm" aria-live="polite">
        {done && (
          <p className="anim-fade-in flex flex-wrap gap-x-3">
            <span className="font-semibold text-brand">{done.text}</span>
            <button type="button" onClick={onUndo} className={link}>
              Өөрчлөлтийг буцаах
            </button>
          </p>
        )}
      </div>

      <div key={`${i}:${ask.title}`} className="anim-row-in flex flex-1 flex-col justify-center py-6">
        <p className="text-[clamp(1.05rem,2vw,1.6rem)] leading-snug font-light break-words text-ink/70">{r.source}</p>
        <h1 className={`mt-3 max-w-[26ch] font-semibold tracking-[-0.02em] text-balance break-words ${titleSize(ask.title)} leading-[1.12]`}>{ask.title}</h1>
        {ask.why && <p className="mt-4 max-w-[70ch] text-base leading-relaxed text-ink/75">{ask.why}</p>}

        <div className={`mt-8 grid gap-3 ${small ? "md:grid-cols-2" : picks.length === 3 ? "md:grid-cols-3" : picks.length > 1 ? "sm:grid-cols-2" : ""}`}>
          {picks.map((p, n) => (
            <button key={p.key} type="button" disabled={busy !== null} aria-pressed={busy === p.label || undefined} onClick={p.run} className={`${p.main || busy === p.label ? solid : quiet} ${small ? "" : "lg:min-h-40"}`}>
              <span className={`font-semibold break-words ${small ? "text-lg leading-snug" : "text-[clamp(1.2rem,2.2vw,1.75rem)] leading-tight"}`}>{p.label}</span>
              <span className="flex w-full items-baseline justify-between gap-3 text-[15px]">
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
              className="min-w-0 flex-1 border-b-2 border-ink/25 bg-transparent px-1 py-3 text-lg placeholder:text-ink/55 focus:border-brand focus:outline-none"
            />
            <button type="submit" disabled={busy !== null || !own.trim()} className="bg-ink px-6 font-semibold text-page disabled:opacity-30">
              Хариулах
            </button>
          </form>
        )}
        <div className="mt-4 min-h-6">
          {busy !== null && <Answering answer={busy} />}
          {busy === null && error && <ClarifyError failure={error} onRetry={() => onReply(error.answer)} />}
        </div>

        <details className="mt-4 text-[15px]" key={`d${i}`} open={ask.kind === "pick" || undefined}>
          <summary className="cursor-pointer text-ink/75">
            Одоогийн код: <span className="tabular font-semibold text-ink">{r.nat ? formatNatCode(r.nat) : formatCode(r.code)}</span>. Үндэслэл харах, код солих
          </summary>
          <div className="mt-3 flex max-w-[80ch] flex-col gap-4 border-l-2 border-ink/15 pl-5">
            <Why row={r} />
            <CodePicker r={r} i={i} onCode={onCode} onTyped={onTyped} />
          </div>
        </details>
      </div>

      <div className="flex flex-wrap justify-between gap-x-8 gap-y-3 border-t border-ink/15 py-5 text-[17px]">
        <div className="flex flex-wrap gap-x-8 gap-y-3">
          {(ask.kind === "fact" || ask.kind === "nat") && (
            <button type="button" disabled={busy !== null} onClick={onSupplier} className={`${link} font-semibold`}>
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
      <p className="tabular text-[15px] text-ink/70">
        {current + 1}-р бараа, нийт {rows.length}. {askQueue(rows).length} асуулт үлдсэн
      </p>
    );
  return (
    <ol aria-label="Бараанууд" className="grid gap-1" style={{ gridTemplateColumns: `repeat(${rows.length}, minmax(0, 1fr))` }}>
      {rows.map((r, i) => {
        const open = r.state === "check";
        const look = i === current ? "bg-ink text-page font-semibold" : r.state === "ready" ? "bg-wash text-on-wash" : "bg-ink/[0.07] text-ink/75";
        return (
          <li key={i}>
            <button
              type="button"
              disabled={!open || i === current}
              aria-current={i === current ? "step" : undefined}
              aria-label={`${i + 1}-р бараа${r.state === "ready" ? ", бэлэн" : ""}`}
              title={r.source}
              onClick={() => onGo(i)}
              className={`tabular h-8 w-full text-[13px] transition-colors duration-500 ${look} enabled:hover:bg-ink/20`}
            >
              <span className={rows.length > 20 ? "max-sm:hidden" : ""}>{i + 1}</span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}
