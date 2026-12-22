"use client";
// How one invoice becomes a classification table: five steps on the left that open one at a time, and what happens in
// each on the right. Goes by itself while it is on screen; the green line under the open step is the clock.
import { Check, CircleHelp, Minus, Pause, Play, Plus, RotateCcw } from "lucide-react";
import { AnimatePresence } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { formatCode, formatNatCode } from "@/lib/hs";
import type { Copy, Lang } from "@/lib/landing-copy";
import { BAG_ANSWERS, BAG_CODES, BAG_PARTS, INVOICE, INVOICE_NO } from "@/lib/landing-goods";
import { EASE, m, Moving } from "../motion";
import { useCalm } from "../use-calm";

type T = Copy["how"];
type Answer = keyof typeof BAG_ANSWERS;
const ANSWERS = ["leather", "plastic", "textile"] as const;
/** Which pieces of the line each fact comes from; what is not on the invoice has none. */
const FROM = [[0, 2], [1], [0], []];
const after = (ms: number) => ({ animationDelay: `${ms}ms` });

function Paper() {
  return (
    <div className="relative w-full overflow-hidden rounded-[12px] bg-paper p-5 shadow-[0_40px_90px_-30px_color-mix(in_srgb,var(--halo)_45%,transparent)] ring-1 ring-ink/12 sm:px-8 sm:py-7">
      <p className="text-[18px] font-bold tracking-[-0.02em] sm:text-[24px]">COMMERCIAL INVOICE</p>
      <p className="tabular mt-0.5 text-[13px] text-muted">{INVOICE_NO} · Sample invoice</p>
      <p aria-hidden className="mt-4 flex justify-between pb-2 text-[12px] text-muted sm:mt-6 sm:text-[13px]">
        <span>Description</span>
        <span>Quantity</span>
      </p>
      <ul>
        {INVOICE.map((x, i) => (
          <li key={x.zh} className="flex items-center justify-between gap-3 border-t border-line py-2.5 text-[16px] sm:py-3.5 sm:text-[20px]">
            <span lang="zh" className="relative isolate font-medium">
              {i === 0 && <span aria-hidden className="anim-grow absolute -inset-x-1.5 -inset-y-0.5 -z-10 origin-left rounded bg-brand/25" style={after(1300)} />}
              {x.zh}
            </span>
            <span className="tabular text-[13px] whitespace-nowrap text-muted sm:text-[16px]">{x.qty}</span>
          </li>
        ))}
      </ul>
      <span aria-hidden className="anim-scan absolute inset-x-0 h-0.5 bg-brand shadow-[0_0_18px_4px_var(--brand)] motion-reduce:hidden" />
    </div>
  );
}

function Facts({ t }: { t: T }) {
  return (
    <div className="flex w-full flex-col gap-7 sm:gap-10">
      <p lang="zh" className="flex flex-wrap items-center gap-1.5 text-[clamp(30px,4vw,52px)] font-bold tracking-[-0.02em]">
        {BAG_PARTS.map((p, i) => (
          <span key={p} className="relative isolate px-1.5">
            <span aria-hidden className="anim-grow absolute inset-0 -z-10 origin-left rounded-lg bg-brand/20" style={after(300 + i * 400)} />
            {p}
          </span>
        ))}
      </p>
      <dl className="border-b border-ink/15">
        {t.facts.map(([k, v], i) => (
          <div key={k} className="anim-rise flex items-baseline justify-between gap-4 border-t border-ink/15 py-3.5 sm:py-4.5" style={after(500 + i * 550)}>
            <dt className="flex flex-wrap items-baseline gap-x-3 text-[15px] text-muted sm:text-[17px]">
              {k}
              <span lang="zh" className="text-[13px] sm:text-[15px]">
                {FROM[i].map((n) => BAG_PARTS[n]).join(" ")}
              </span>
            </dt>
            <dd className={`text-right text-[18px] font-bold tracking-[-0.02em] sm:text-[23px] ${FROM[i].length ? "" : "text-warn"}`}>{v}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function Codes({ t }: { t: T }) {
  return (
    <table className="w-full text-left">
      <thead className="text-[13px] text-muted sm:text-[15px]">
        <tr>
          <th scope="col" className="pr-5 pb-3 font-medium">
            {t.candidates}
          </th>
          <th scope="col" className="pb-3 font-medium">
            {t.difference}
          </th>
        </tr>
      </thead>
      <tbody>
        {BAG_CODES.map((c, i) => (
          <tr key={c} className="anim-rise border-t border-ink/15" style={after(200 + i * 700)}>
            <td className="tabular py-5 pr-5 text-[clamp(28px,4.2vw,54px)] leading-none font-bold tracking-[-0.04em] whitespace-nowrap text-brand-strong sm:py-8 sm:pr-10">{formatCode(c)}</td>
            <td className="w-full text-[16px] leading-snug sm:text-[20px]">{t.differ[i]}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Question({ t, answer, onAnswer }: { t: T; answer: Answer | null; onAnswer: (a: Answer) => void }) {
  return (
    <div className="flex w-full flex-col gap-6 sm:gap-8">
      <CircleHelp className="anim-rise size-10 text-brand sm:size-12" strokeWidth={1.5} aria-hidden />
      <div className="anim-rise flex flex-col gap-3" style={after(150)}>
        <p className="text-[clamp(25px,3vw,40px)] leading-[1.1] font-bold tracking-[-0.035em] text-balance">{t.ask}</p>
        <p className="text-[16px] text-muted sm:text-[18px]">{t.askWhy}</p>
      </div>
      <div role="group" aria-label={t.ask} className="anim-rise flex flex-wrap gap-2.5" style={after(350)}>
        {ANSWERS.map((a) => (
          <button key={a} type="button" aria-pressed={a === answer} onClick={() => onAnswer(a)} className={`flex h-12 cursor-pointer items-center gap-2 rounded-full px-5 text-[16px] font-semibold outline-offset-2 transition-colors focus-visible:outline-2 focus-visible:outline-brand ${a === answer ? "bg-brand text-on-brand" : "ring-[1.5px] ring-ink/40 ring-inset hover:bg-ink/[0.07]"}`}>
            {a === answer && <Check className="size-[18px]" aria-hidden />}
            {t.answers[a]}
          </button>
        ))}
      </div>
      <p role="status" className="min-h-[1.6em] text-[16px] font-semibold text-brand-strong sm:text-[19px]">
        {answer && (
          <span key={answer} className="anim-rise tabular inline-block">
            {t.code}: {formatNatCode(BAG_ANSWERS[answer])}
          </span>
        )}
      </p>
    </div>
  );
}

function Table({ t, lang, answer }: { t: T; lang: Lang; answer: Answer | null }) {
  return (
    <table className="w-full text-left">
      <thead className="text-[13px] text-muted sm:text-[15px]">
        <tr>
          {[t.product, t.code, t.state].map((h, i) => (
            <th key={h} scope="col" className={`pb-3 font-medium ${i === 2 ? "text-right max-sm:hidden" : "pr-3 max-sm:nth-2:pr-0 max-sm:nth-2:text-right"}`}>
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {INVOICE.map((x, i) => {
          // The bag has its code once its material is known.
          const bag = i === 0;
          const ready = bag ? answer !== null : x.ready;
          const code = bag ? answer && BAG_ANSWERS[answer] : x.code;
          const badge = <span className={`inline-block rounded-full px-3 py-1 text-[13px] font-semibold whitespace-nowrap ${ready ? "bg-brand/12 text-brand-strong" : "text-warn ring-1 ring-warn/50 ring-inset"}`}>{ready ? t.ready : t.check}</span>;
          const why = !bag ? t.why[i] : answer ? `${t.why[0]}: ${t.answers[answer].toLowerCase()}` : t.missing;
          return (
            <tr key={x.zh} className="anim-rise border-t border-ink/15" style={after(150 + i * 180)}>
              <td className="py-2.5 pr-3 sm:py-3.5">
                <span className="block text-[14px] leading-snug font-semibold sm:text-[17px]">{lang === "mn" ? x.mn : x.en}</span>
                <span className="block text-[12px] leading-snug text-muted sm:text-[14px]">{why}</span>
              </td>
              <td className="tabular text-[16px] font-bold whitespace-nowrap max-sm:py-2 max-sm:text-right sm:pr-3 sm:text-[23px]">
                {code ? formatNatCode(code) : "4202.2…"}
                <span className="mt-1 block tracking-normal sm:hidden">{badge}</span>
              </td>
              <td className="text-right max-sm:hidden">
                {badge}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

export function InvoiceStory({ t, lang }: { t: T; lang: Lang }) {
  const calm = useCalm();
  const box = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState(0);
  /** Counts the replays, so the first step starts over even when it is the open one. */
  const [run, setRun] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [seen, setSeen] = useState(false);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [leaving, setLeaving] = useState(false);
  /** The mouse is on the picture: someone is reading it, or about to answer. */
  const [held, setHeld] = useState(false);
  const view = useRef<HTMLDivElement>(null);
  const last = t.steps.length - 1;

  useEffect(() => {
    if (!box.current) return;
    const watch = new IntersectionObserver(([e]) => setSeen(e.isIntersecting), { threshold: 0.35 });
    watch.observe(box.current);
    return () => watch.disconnect();
  }, []);

  // An answer is shown for a moment, then the table it leads to.
  useEffect(() => {
    if (!leaving) return;
    const id = setTimeout(() => {
      setLeaving(false);
      setAt(last);
    }, 1600);
    return () => clearTimeout(id);
  }, [leaving, answer, last]);

  const runs = playing && !calm;
  // Left alone, the demonstration answers for itself, so its table is complete.
  const waiting = at === 3 && answer === null && runs && seen && !held;
  useEffect(() => {
    if (!waiting) return;
    const id = setTimeout(() => setAnswer("leather"), 2600);
    return () => clearTimeout(id);
  }, [waiting]);

  const open = (i: number) => {
    setLeaving(false);
    setPlaying(false);
    setAt(i);
    // On a phone the picture is above the steps, and may have been scrolled away.
    if (view.current && view.current.getBoundingClientRect().top < 0) view.current.scrollIntoView({ block: "start" });
  };
  const replay = () => {
    setLeaving(false);
    setAnswer(null);
    setAt(0);
    setRun(run + 1);
    setPlaying(true);
  };
  const next = () => {
    if (at < last) setAt(at + 1);
    else setPlaying(false);
  };
  const control = "flex size-11 cursor-pointer items-center justify-center rounded-full bg-ink/[0.07] outline-offset-2 transition-colors hover:bg-ink/[0.13] focus-visible:outline-2 focus-visible:outline-brand";

  return (
    <Moving>
      <section id="how" aria-labelledby="how-title" className="w-full overflow-hidden bg-ground">
        <div className="mx-auto flex w-full max-w-[1240px] flex-col gap-10 px-5 py-24 sm:px-10 sm:py-28">
          <h2 id="how-title" className="text-[clamp(34px,5.4vw,72px)] leading-[1.04] font-bold tracking-[-0.05em] text-balance">
            {t.title}
          </h2>

          <div ref={box} className="grid gap-x-14 gap-y-8 lg:grid-cols-[3fr_4fr] lg:items-center">
            <div className="flex flex-col gap-6 max-lg:order-2">
              <ol>
                {t.steps.map((s, i) => {
                  const on = i === at;
                  return (
                    <li key={s.title} className="relative pl-9">
                      {/* The stepper: a dot, and the line down to the next one. */}
                      <span aria-hidden className={`absolute top-[23px] left-0 z-10 size-3.5 rounded-full ring-4 ring-ground transition-colors duration-500 ${i <= at ? "bg-brand" : "bg-[color-mix(in_srgb,var(--ink)_25%,var(--ground))]"}`}>
                        {on && <span className="absolute -inset-1.5 rounded-full border-[1.5px] border-brand" />}
                      </span>
                      {i < last && (
                        <span aria-hidden className="absolute top-[30px] -bottom-[30px] left-[6px] w-0.5 bg-ink/12">
                          <span className={`block h-full origin-top bg-brand transition-transform duration-700 ease-[var(--ease-spring)] ${i < at ? "" : "scale-y-0"}`} />
                        </span>
                      )}
                      <h3>
                        <button type="button" id={`step-${i}`} aria-expanded={on} aria-controls={`step-text-${i}`} onClick={() => open(i)} className={`flex w-full cursor-pointer items-baseline gap-3 rounded-lg py-4 text-left text-[18px] leading-snug tracking-[-0.025em] outline-offset-2 transition-colors duration-300 focus-visible:outline-2 focus-visible:outline-brand sm:text-[20px] ${on ? "font-bold" : "font-semibold text-muted hover:text-ink"}`}>
                          <span className={`tabular text-[14px] font-semibold ${on ? "text-brand-strong" : ""}`}>0{i + 1}</span>
                          <span className="flex-1">{s.title}</span>
                          {on ? <Minus className="size-5 shrink-0 self-center" aria-hidden /> : <Plus className="size-5 shrink-0 self-center" aria-hidden />}
                        </button>
                      </h3>
                      <div id={`step-text-${i}`} role="region" aria-labelledby={`step-${i}`} className={`grid transition-[grid-template-rows,visibility] duration-500 ease-[var(--ease-spring)] ${on ? "grid-rows-[1fr]" : "invisible grid-rows-[0fr]"}`}>
                        {/* The same room in every step, so the page under it does not jump. */}
                        <p className="overflow-hidden text-[16px] leading-[1.6] text-muted">
                          <span className="block min-h-[calc(4.8em+18px)] xl:min-h-[calc(3.2em+18px)]">{s.text}</span>
                        </p>
                      </div>
                      <span aria-hidden className="block h-0.5 bg-[linear-gradient(var(--line),var(--line))] bg-[length:100%_1px] bg-bottom bg-no-repeat">
                        {on && <span key={run} onAnimationEnd={next} className={`block h-full origin-left bg-brand ${calm ? "" : "anim-clock"}`} style={{ animationPlayState: runs && seen && !held && !leaving ? "running" : "paused" }} />}
                      </span>
                    </li>
                  );
                })}
              </ol>
              {!calm && (
                <div className="flex gap-2 pl-9">
                  <button type="button" onClick={() => (at === last && !playing ? replay() : setPlaying(!playing))} aria-label={playing ? t.pause : t.play} title={playing ? t.pause : t.play} className={control}>
                    {playing ? <Pause className="size-[18px]" aria-hidden /> : <Play className="size-[18px]" aria-hidden />}
                  </button>
                  <button type="button" onClick={replay} aria-label={t.replay} title={t.replay} className={control}>
                    <RotateCcw className="size-[18px]" aria-hidden />
                  </button>
                </div>
              )}
            </div>

            <div ref={view} onPointerEnter={() => setHeld(true)} onPointerLeave={() => setHeld(false)} className="relative flex h-[450px] scroll-mt-20 items-center sm:h-[480px]">
              <div aria-hidden className="absolute -inset-x-10 -inset-y-10 bg-[radial-gradient(closest-side,var(--glow),transparent)]" />
              <AnimatePresence mode="wait" initial={false}>
                <m.div key={`${run}-${at}`} initial={{ opacity: 0, y: 28 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -20 }} transition={{ duration: 0.35, ease: EASE }} className="relative w-full">
                  {at === 0 && <Paper />}
                  {at === 1 && <Facts t={t} />}
                  {at === 2 && <Codes t={t} />}
                  {at === 3 && (
                    <Question
                      t={t}
                      answer={answer}
                      onAnswer={(a) => {
                        setAnswer(a);
                        setLeaving(true);
                      }}
                    />
                  )}
                  {at === 4 && <Table t={t} lang={lang} answer={answer} />}
                </m.div>
              </AnimatePresence>
            </div>
          </div>
        </div>
      </section>
    </Moving>
  );
}
