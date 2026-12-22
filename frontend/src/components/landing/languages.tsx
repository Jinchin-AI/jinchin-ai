"use client";
import { useEffect, useRef, useState } from "react";
import { formatNatCode } from "@/lib/hs";
import type { Copy } from "@/lib/landing-copy";
import { WORDS, WORDS_CODE } from "@/lib/landing-goods";
import { useCalm } from "../use-calm";

/** One product as each language writes it, above the one code they share. A soft light goes down the rows; it waits while pointed at. */
export function Languages({ t }: { t: Copy["features"]["languages"] }) {
  const calm = useCalm();
  const box = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState(0);
  const [seen, setSeen] = useState(false);
  const [held, setHeld] = useState(false);

  useEffect(() => {
    if (!box.current) return;
    const watch = new IntersectionObserver(([e]) => setSeen(e.isIntersecting));
    watch.observe(box.current);
    return () => watch.disconnect();
  }, []);
  useEffect(() => {
    if (calm || held || !seen) return;
    const id = setInterval(() => setAt((n) => (n + 1) % WORDS.length), 2000);
    return () => clearInterval(id);
  }, [calm, held, seen]);

  return (
    <div ref={box} onPointerEnter={() => setHeld(true)} onPointerLeave={() => setHeld(false)} className="flex flex-col gap-4">
      <div className="relative -mx-3">
        {!calm && <span aria-hidden className="absolute inset-x-0 top-0 h-11 rounded-xl bg-brand/10 transition-transform duration-500 ease-[var(--ease-out)]" style={{ transform: `translateY(${at * 100}%)` }} />}
        <dl className="relative text-[15px]">
          {WORDS.map((w, i) => (
            <div key={w.lang} lang={w.lang} className="flex h-11 items-center justify-between gap-3 px-3">
              <dt className="flex shrink-0 items-center gap-2.5 text-muted">
                <span aria-hidden className="text-[18px] leading-none text-ink">
                  {w.flag}
                </span>
                {w.name}
              </dt>
              <dd className={`text-right leading-tight font-medium transition-colors duration-500 ${!calm && i === at ? "text-brand-strong" : ""}`}>{w.text}</dd>
            </div>
          ))}
        </dl>
      </div>
      <p className="flex items-center justify-between gap-3 border-t border-line pt-4">
        <span className="text-[15px] text-muted">{t.code}</span>
        <span className="tabular text-[24px] leading-tight font-bold tracking-[-0.03em] text-brand-strong">{formatNatCode(WORDS_CODE)}</span>
      </p>
    </div>
  );
}
