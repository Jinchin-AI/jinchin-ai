"use client";

import { useEffect, useRef, useState } from "react";
import { formatCode, formatNatCode } from "@/lib/hs";
import { DEMO_ALL, DEMO_ANSWERS, DEMO_DATE, type DemoAnswer } from "@/lib/landing-demo";
import { CheckIcon } from "./icons";
import { BEAT, CodeArrives, EASE, m, Moving } from "./motion";
import { useCalm } from "./use-calm";

const STEP_MS = 850;

/** All codes of the tariff counted down to the ones the search kept. */
function Count({ to }: { to: number }) {
  const el = useRef<HTMLSpanElement>(null);
  const calm = useCalm();
  useEffect(() => {
    if (calm) return;
    let raf = 0;
    const t0 = performance.now();
    const tick = (t: number) => {
      const p = Math.min(1, Math.max(0, t - t0) / (STEP_MS * 0.9));
      if (el.current) el.current.textContent = Math.round(to + (DEMO_ALL - to) * (1 - p) ** 3).toLocaleString("en-US");
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [to, calm]);
  return <span ref={el}>{calm ? to : DEMO_ALL.toLocaleString("en-US")}</span>;
}

/** One recorded answer, played once and then left on screen. */
function Play({ a }: { a: DemoAnswer }) {
  const calm = useCalm();
  const [n, setN] = useState(0);
  const [started, setStarted] = useState(false);
  const top = useRef<HTMLDivElement>(null);
  const last = a.steps.length;
  // On a phone the card begins below the fold: it waits until it is seen.
  useEffect(() => {
    const el = top.current;
    if (!el) return;
    const watch = new IntersectionObserver(([e]) => e.isIntersecting && setStarted(true), { threshold: 0.6 });
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  useEffect(() => {
    if (calm || !started || n >= last) return;
    const id = setTimeout(() => setN(n + 1), STEP_MS);
    return () => clearTimeout(id);
  }, [n, last, calm, started]);

  /** Steps finished so far. */
  const at = calm ? last : n;
  const done = at === last;
  const hs6 = a.code.slice(0, 6);
  const joins = a.steps.findIndex((s) => s.adds);
  const codes = a.shortlist.includes(hs6) ? a.shortlist : [...a.shortlist, hs6];

  return (
    <div aria-hidden className="flex flex-col gap-5">
      <div className="grid gap-5 sm:grid-cols-[1fr_1.15fr] sm:gap-8">
        <div ref={top} className="flex flex-col gap-3">
          <p lang="en" className="text-[15px] font-semibold">
            {a.line}
          </p>
          <ol className="flex min-h-[8.5rem] flex-col gap-2 text-sm">
            {a.steps.map((s, i) => (
              <m.li
                key={s.text}
                initial={false}
                animate={{ opacity: i < at ? 1 : 0, y: i < at ? 0 : 6 }}
                transition={{ duration: 0.3, ease: EASE }}
                className="flex items-start gap-2 leading-snug text-muted"
              >
                <CheckIcon className="mt-0.5 size-3.5 shrink-0 text-brand" />
                {s.text}
              </m.li>
            ))}
          </ol>
        </div>

        <div className="flex flex-col gap-3">
          <p className="tabular text-sm text-muted">
            <span className="text-lg font-bold text-ink">
              {done ? 1 : started && <Count to={a.kept} />}
              {!done && !started && DEMO_ALL.toLocaleString("en-US")}
            </span>{" "}
            {done ? "код сонгосон" : "код үлдсэн"}
          </p>
          <ul className="tabular grid grid-cols-4 gap-1.5 text-[13px]">
            {codes.map((c, i) => {
              const chosen = c === hs6;
              const here = chosen && joins >= 0 ? at > joins : at > 0;
              return (
                <m.li
                  key={c}
                  initial={false}
                  animate={{ opacity: !here ? 0 : 1, scale: here ? 1 : 0.9 }}
                  transition={{ duration: 0.3, delay: at === 1 ? i * 0.025 : 0, ease: EASE }}
                  className={`rounded-lg py-1.5 text-center transition-colors duration-300 ${!done ? "bg-ink/[0.06] text-muted" : chosen ? "bg-brand font-semibold text-on-brand" : "text-muted line-through decoration-ink/40"}`}
                >
                  {formatCode(c)}
                </m.li>
              );
            })}
          </ul>
        </div>
      </div>

      <div className="min-h-[15.5rem] border-t border-line pt-5 sm:min-h-[10.5rem]">
        {done && (
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-x-8 gap-y-3 sm:flex-row sm:items-center">
              <p className="tabular text-[38px] leading-none font-bold tracking-[-0.02em] text-brand-strong sm:text-[42px]">
                <CodeArrives code={a.code} />
              </p>
              <ol className="flex flex-col gap-0.5 text-[13px]">
                {a.path.map((text, i) => (
                  <m.li key={text} initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.35, delay: (i + 1) * BEAT, ease: EASE }}>
                    <span className="tabular inline-block w-[5em] font-semibold">{formatCode(a.code.slice(0, 2 * i + 2))}</span>
                    <span className="text-muted">{text}</span>
                  </m.li>
                ))}
              </ol>
            </div>
            <m.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.4, delay: 4 * BEAT }} className="text-[15px] leading-relaxed text-muted">
              {a.first !== hs6 && <>Хайлтын эхний таамаг {formatCode(a.first)} байсан ч AI өөр кодыг сонгосон. </>}
              {a.reason}
            </m.p>
          </div>
        )}
      </div>
    </div>
  );
}

/** The AI at work, for someone who has not signed in: pick a product and watch a recorded answer. */
export function LiveDemo() {
  const [{ i, run }, setPick] = useState({ i: 0, run: 0 });
  const a = DEMO_ANSWERS[i];
  return (
    <Moving>
      <section aria-label="Жишээ бараа" className="w-full max-w-[800px] rounded-[26px] bg-paper p-5 shadow-[var(--shadow)] ring-1 ring-line sm:p-7">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
          <div className="flex flex-wrap gap-1.5">
            {DEMO_ANSWERS.map((d, k) => (
              <button
                key={d.name}
                type="button"
                aria-pressed={k === i}
                // Pressing the same product again plays it again.
                onClick={() => setPick({ i: k, run: run + 1 })}
                className={`rounded-full px-4 py-2 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand ${
                  k === i ? "bg-brand/10 text-brand-strong" : "bg-ink/[0.05] text-muted hover:bg-ink/10"
                }`}
              >
                {d.name}
              </button>
            ))}
          </div>
          <p className="text-[13px] text-muted">Жишээ: AI-ийн өгсөн хариу, {DEMO_DATE}</p>
        </div>
        <Play key={run} a={a} />
        {/* The picture above is hidden from screen readers; they get the answer in one go. */}
        <p role="status" className="sr-only">
          {`${a.line}: ${formatNatCode(a.code)}. ${a.reason}`}
        </p>
      </section>
    </Moving>
  );
}
