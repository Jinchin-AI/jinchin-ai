"use client";
import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { formatNatCode } from "@/lib/hs";
import type { Copy } from "@/lib/landing-copy";
import { importTax, type TAX_GOODS } from "@/lib/landing-tax";
import { useCalm } from "../use-calm";

type Goods = { id: (typeof TAX_GOODS)[number]["id"]; code: string; duty: number; vat: number };
type Part = "goods" | "duty" | "vat";

const MOST = 999_999_999;
const money = (n: number) => `${Math.round(n).toLocaleString("en-US")} ₮`;
const COLOR: Record<Part, string> = { goods: "color-mix(in srgb, var(--ink) 18%, transparent)", duty: "var(--brand)", vat: "var(--teal)" };

/** Glides to a new number instead of jumping. */
function useGlide(to: number) {
  const calm = useCalm();
  const [n, setN] = useState(to);
  const now = useRef(to);
  useEffect(() => {
    const from = now.current;
    if (calm || from === to) return;
    const t0 = performance.now();
    let raf = requestAnimationFrame(function tick(t) {
      const p = Math.min(1, Math.max(0, t - t0) / 450);
      now.current = from + (to - from) * (1 - (1 - p) ** 3);
      setN(now.current);
      if (p < 1) raf = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(raf);
  }, [to, calm]);
  return calm ? to : n;
}

/** The sum in the ring's middle: the whole tax, or the part being pointed at. */
function Donut({ parts, title, amount, onPoint }: { parts: { id: Part; n: number; dim: boolean }[]; title: string; amount: number; onPoint: (p: Part | null) => void }) {
  const all = parts.reduce((s, p) => s + p.n, 0);
  const share = parts.map((p) => (all ? p.n / all : p.id === "goods" ? 1 : 0));
  // A small gap between the parts, when there is more than one.
  const gap = share.filter((s) => s > 0).length > 1 ? 0.008 : 0;
  return (
    <div aria-hidden className="relative mx-auto size-[220px] shrink-0">
      <svg viewBox="0 0 100 100" className="size-full -rotate-90">
        {parts.map((p, i) => {
          const from = share.slice(0, i).reduce((s, x) => s + x, 0);
          return share[i] > 0 && <circle key={p.id} cx="50" cy="50" r="43" fill="none" stroke={COLOR[p.id]} strokeWidth="9" pathLength="1" strokeDasharray={`${Math.max(0.002, share[i] - gap)} 1`} strokeDashoffset={-from} onPointerEnter={() => onPoint(p.id)} onPointerLeave={() => onPoint(null)} className={`transition-opacity duration-300 ${p.dim ? "opacity-30" : ""}`} />;
        })}
      </svg>
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-1 px-9 text-center">
        <span className="text-[13px] leading-tight text-muted">{title}</span>
        <span className={`tabular leading-tight font-bold tracking-[-0.035em] whitespace-nowrap ${amount >= 1e8 ? "text-[18px]" : "text-[22px]"}`}>{money(amount)}</span>
      </div>
    </div>
  );
}

/** What importing this would cost in tax. The rates come from the tariff, by way of the server. */
export function TaxCard({ t, goods, date }: { t: Copy["features"]["tax"]; goods: Goods[]; date: string }) {
  const [at, setAt] = useState(0);
  const [value, setValue] = useState(20_000_000);
  /** What is being typed, without separators, so the cursor stays where it is. */
  const [typed, setTyped] = useState<string | null>(null);
  const [part, setPart] = useState<Part | null>(null);
  const g = goods[at];
  const sum = importTax(value, g.duty, g.vat);
  const shown = { goods: useGlide(value), duty: useGlide(sum.duty), vat: useGlide(sum.vat), total: useGlide(sum.total), landed: useGlide(sum.landed) };
  const names: Record<Part, string> = { goods: t.value, duty: t.duty, vat: t.vat };
  const point = (p: Part) => ({ onPointerEnter: () => setPart(p), onPointerLeave: () => setPart(null) });
  const row = (p: Part, rate?: number) => (
    <div className={`-mx-2 flex items-baseline justify-between gap-3 rounded-lg px-2 py-1.5 transition-colors ${part === p ? "bg-ink/[0.05]" : ""}`} {...point(p)}>
      <dt className="flex items-baseline gap-2.5 text-muted">
        <span aria-hidden className="size-2.5 shrink-0 rounded-full" style={{ background: COLOR[p] }} />
        <span>
          {names[p]}
          {rate !== undefined && <span className="tabular ml-1.5 text-muted">{rate}%</span>}
        </span>
      </dt>
      <dd className="tabular whitespace-nowrap">{money(shown[p])}</dd>
    </div>
  );
  return (
    <div className="flex flex-col gap-6">
      <div role="group" aria-label={t.pick} className="flex flex-wrap gap-2">
        {goods.map((x, i) => (
          <button key={x.id} type="button" aria-pressed={i === at} onClick={() => setAt(i)} className={`cursor-pointer rounded-full px-4 py-2 text-[14px] font-medium outline-offset-2 transition-colors focus-visible:outline-2 focus-visible:outline-brand pointer-coarse:py-2.5 ${i === at ? "bg-brand/12 text-brand-strong" : "bg-ink/[0.05] text-muted hover:bg-ink/10"}`}>
            {t.goods[x.id]}
          </button>
        ))}
      </div>
      <div className="grid items-center gap-x-10 gap-y-7 sm:grid-cols-[1fr_auto]">
        <div className="flex min-w-0 flex-col gap-4 text-[15px]">
          <p className="flex items-center justify-between gap-3">
            <span className="text-muted">{t.code}</span>
            <span className="tabular rounded-lg bg-brand/12 px-2.5 py-1 font-bold text-brand-strong">{formatNatCode(g.code)}</span>
          </p>
          <div className="flex flex-col gap-2.5">
            <div className="flex items-center justify-between gap-3">
              <label htmlFor="tax-value" className="text-muted">
                {t.value}
              </label>
              <span className="tabular flex h-10 w-[158px] items-center gap-1 rounded-xl px-3 font-semibold ring-1 ring-ink/25 ring-inset focus-within:ring-2 focus-within:ring-brand">
                <input
                  id="tax-value"
                  inputMode="numeric"
                  autoComplete="off"
                  value={typed ?? value.toLocaleString("en-US")}
                  onFocus={(e) => {
                    const field = e.currentTarget;
                    // The text loses its separators, which would also lose the selection: do it at once, then select.
                    flushSync(() => setTyped(value ? String(value) : ""));
                    field.select();
                  }}
                  onBlur={() => setTyped(null)}
                  onChange={(e) => {
                    const digits = e.target.value.replace(/\D/g, "").slice(0, 9);
                    setTyped(digits);
                    setValue(Math.min(MOST, Number(digits)));
                  }}
                  className="w-full min-w-0 bg-transparent text-right outline-none max-sm:text-[16px]"
                />
                <span aria-hidden>₮</span>
              </span>
            </div>
            <input type="range" min={1e6} max={1e8} step={5e5} value={value} aria-label={t.value} aria-valuetext={money(value)} onChange={(e) => setValue(Number(e.target.value))} className="h-6 w-full cursor-pointer accent-[var(--brand)]" />
          </div>
          <dl className="flex flex-col">
            {row("duty", g.duty)}
            {row("vat", g.vat)}
            <div className="mt-2 flex items-baseline justify-between gap-3 border-t border-line pt-3 text-[17px] font-bold">
              <dt>{t.total}</dt>
              <dd className="tabular whitespace-nowrap">{money(shown.total)}</dd>
            </div>
            <div className="flex items-baseline justify-between gap-3 pt-1.5 text-muted">
              <dt>{t.landed}</dt>
              <dd className="tabular whitespace-nowrap">{money(shown.landed)}</dd>
            </div>
          </dl>
        </div>
        <Donut parts={(["goods", "duty", "vat"] as const).map((id) => ({ id, n: shown[id], dim: part !== null && part !== id }))} title={part ? names[part] : t.total} amount={part ? shown[part] : shown.total} onPoint={setPart} />
      </div>
      <p className="text-[13px] text-muted">
        {t.note} <span className="whitespace-nowrap">{date}</span>
      </p>
    </div>
  );
}
