"use client";
// Small working pictures inside the feature cards. The goods are made up; the tax rates come from the tariff.
import { Check, Pause, Play, ShieldCheck, TriangleAlert } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { formatNatCode } from "@/lib/hs";
import type { Copy, Lang } from "@/lib/landing-copy";
import { INVOICE } from "@/lib/landing-goods";
import { useCalm } from "../use-calm";

type T = Copy["features"];

/** How long each scene lasts: the invoice, the scan, the names, the prices, the shield, and the finished picture. */
const SCENES = [1000, 1500, 1000, 500, 1000, 3000];
const DONE = SCENES.length - 1;

/** Reads the example invoice and covers its prices, over and over while it is on screen. The prices are made up. */
export function Papers({ t }: { t: T["papers"] }) {
  const calm = useCalm();
  const box = useRef<HTMLDivElement>(null);
  const [scene, setScene] = useState(DONE);
  const [seen, setSeen] = useState(false);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (!box.current) return;
    const watch = new IntersectionObserver(
      ([e]) => {
        setSeen(e.isIntersecting);
        if (e.isIntersecting) setScene(0);
      },
      { threshold: 0.5 },
    );
    watch.observe(box.current);
    return () => watch.disconnect();
  }, []);
  useEffect(() => {
    if (calm || paused || !seen) return;
    const id = setTimeout(() => setScene((scene + 1) % SCENES.length), SCENES[scene]);
    return () => clearTimeout(id);
  }, [calm, paused, seen, scene]);

  const at = calm ? DONE : scene;
  const named = at >= 2;
  const covered = at >= 3;
  const safe = at >= 4;
  const row = "grid grid-cols-[1fr_auto_3.9rem] items-center gap-3";
  return (
    <div ref={box} className="flex flex-col gap-4">
      <div aria-hidden className="relative text-[13px]">
        <p className={`${row} pb-2 text-[12px] text-muted`}>
          <span>{t.name}</span>
          <span>{t.qty}</span>
          <span className="text-right">{t.price}</span>
        </p>
        {INVOICE.map((x, i) => (
          <p key={x.zh} className={`${row} border-t border-line py-2.5`}>
            <span lang="zh" className="relative isolate justify-self-start font-medium">
              <span className={`absolute -inset-x-1 -inset-y-0.5 -z-10 origin-left rounded bg-brand/20 transition-transform duration-500 ease-[var(--ease-out)] ${named ? "" : "scale-x-0"}`} style={{ transitionDelay: named ? `${i * 110}ms` : "0ms" }} />
              {x.zh}
            </span>
            <span className="tabular whitespace-nowrap text-muted">{x.qty}</span>
            <span className="tabular relative text-right whitespace-nowrap">
              <span className={`transition-[opacity,filter] duration-400 ${covered ? "opacity-0 blur-[5px]" : ""}`}>¥ {x.price}</span>
              <span className={`absolute inset-0 tracking-[0.08em] text-muted transition-opacity duration-400 ${covered ? "" : "opacity-0"}`}>¥ ••••</span>
            </span>
          </p>
        ))}
        {at === 1 && <span className="anim-scan-once absolute -inset-x-2 h-0.5 bg-brand shadow-[0_0_18px_4px_var(--brand)]" />}
      </div>
      <div className="flex min-h-11 items-center justify-between gap-3 border-t border-line pt-3">
        <p className={`flex items-center gap-2 text-[13px] leading-snug font-medium text-brand-strong transition-[opacity,translate] duration-500 ${safe ? "" : "translate-y-1.5 opacity-0"}`}>
          <ShieldCheck className="size-5 shrink-0" aria-hidden />
          {t.safe}
        </p>
        {!calm && (
          <button type="button" onClick={() => setPaused(!paused)} aria-label={paused ? t.play : t.pause} title={paused ? t.play : t.pause} className="flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full bg-ink/[0.07] outline-offset-2 transition-colors hover:bg-ink/[0.13] focus-visible:outline-2 focus-visible:outline-brand pointer-coarse:size-11">
            {paused ? <Play className="size-3.5" aria-hidden /> : <Pause className="size-3.5" aria-hidden />}
          </button>
        )}
      </div>
    </div>
  );
}

export function Preflight({ t, lang }: { t: T["check"]; lang: Lang }) {
  const [at, setAt] = useState(2);
  // The third line is packed short.
  const packed = INVOICE.map((x, i) => (i === 2 ? "980 PCS" : x.qty));
  const ok = packed[at] === INVOICE[at].qty;
  return (
    <div className="flex flex-col gap-3">
      <p className="tabular grid grid-cols-[1fr_4.5rem_4.5rem] gap-2 px-3 text-right text-[12px] text-muted">
        <span />
        <span>{t.invoice}</span>
        <span>{t.packing}</span>
      </p>
      <div className="flex flex-col gap-1">
        {INVOICE.map((x, i) => (
          <button
            key={x.zh}
            type="button"
            aria-pressed={i === at}
            onClick={() => setAt(i)}
            className={`tabular grid cursor-pointer grid-cols-[1fr_4.5rem_4.5rem] items-center gap-2 rounded-xl px-3 py-2.5 text-right text-[14px] transition-colors focus-visible:outline-2 focus-visible:outline-brand ${i === at ? "bg-ink/[0.05]" : "hover:bg-ink/[0.03]"}`}
          >
            <span className="line-clamp-2 text-left leading-snug font-medium">{lang === "mn" ? x.mn : x.en}</span>
            <span>{x.qty}</span>
            <span className={packed[i] === x.qty ? "" : "font-bold text-warn"}>{packed[i]}</span>
          </button>
        ))}
      </div>
      <p role="status" className={`flex min-h-[3.2em] items-start gap-2 px-3 text-[14px] ${ok ? "text-brand-strong" : "text-warn"}`}>
        {ok ? <Check className="mt-0.5 size-4 shrink-0" aria-hidden /> : <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />}
        {ok ? t.same : t.differs}
      </p>
    </div>
  );
}

export function Review({ t, lang }: { t: T["review"]; lang: Lang }) {
  const [done, setDone] = useState(false);
  const x = INVOICE[3];
  return (
    <div className="relative flex flex-col gap-4 rounded-2xl bg-ink/[0.07] p-5">
      <p className="text-[13px] text-muted">{t.from}</p>
      <div>
        <p className="font-semibold">{lang === "mn" ? x.mn : x.en}</p>
        <p className="tabular text-[34px] leading-tight font-bold tracking-[-0.03em]">{formatNatCode(x.code)}</p>
      </div>
      <button type="button" onClick={() => setDone(!done)} className={`h-11 cursor-pointer rounded-full text-[15px] font-semibold outline-offset-2 transition-colors focus-visible:outline-2 focus-visible:outline-brand ${done ? "bg-ink/10 hover:bg-ink/20" : "bg-brand text-on-brand hover:bg-brand-strong"}`}>
        {done ? t.again : t.approve}
      </button>
      <p role="status" className="absolute top-4 right-4">
        {done && <span className="anim-stamp block rotate-6 rounded-lg border-2 border-brand px-2.5 py-1 text-[14px] font-extrabold text-brand uppercase" style={{ animationDelay: "0ms" }}>{t.done}</span>}
      </p>
    </div>
  );
}
