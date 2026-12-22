"use client";
import { FileCheck2, Maximize2, Settings2, ShieldCheck, Truck, UserRound, X } from "lucide-react";
import Image from "next/image";
import { useRef, useState, type KeyboardEvent } from "react";
import type { Copy } from "@/lib/landing-copy";

/** In the order the work flows. The pictures in public/landing are the real pages, whole, with a made-up company: 1920 wide and this high. */
const TABS = [
  { id: "client", Icon: UserRound, high: 1532 },
  { id: "broker", Icon: FileCheck2, high: 1415 },
  { id: "senior", Icon: ShieldCheck, high: 2628 },
  { id: "sales", Icon: Truck, high: 1767 },
  { id: "admin", Icon: Settings2, high: 2108 },
] as const;
type Tab = (typeof TABS)[number];

/** One screen in the visitor's own theme. The other theme's picture is not shown, so it is not downloaded either. */
function Screen({ tab, alt, sizes, className }: { tab: Tab; alt: string; sizes: string; className?: string }) {
  return (["light", "dark"] as const).map((s) => <Image key={s} src={`/landing/${tab.id}-${s}.webp`} alt={alt} width={1920} height={tab.high} sizes={sizes} className={`only-${s} ${className ?? ""}`} />);
}

/** The outline of a dashboard, under the pictures: on a slow connection the window is never empty. */
function Outline() {
  const block = "rounded-[8px] bg-ink/[0.09]";
  return (
    <div aria-hidden className="absolute inset-0 grid grid-cols-[17%_1fr] gap-[3%] p-[3%] motion-safe:animate-pulse">
      <div className={block} />
      <div className="grid grid-cols-4 grid-rows-[1fr_1.6fr_6fr] gap-3">
        <div className={`${block} col-span-2`} />
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className={`${block} row-start-2`} />
        ))}
        <div className={`${block} col-span-2 row-start-3`} />
        <div className={`${block} col-span-2 row-start-3`} />
      </div>
    </div>
  );
}

export function Showcase({ t }: { t: Copy["product"] }) {
  const [at, setAt] = useState(1);
  const list = useRef<HTMLDivElement>(null);
  const full = useRef<HTMLDialogElement>(null);
  const pick = (i: number) => {
    setAt(i);
    // On a phone the row of roles is wider than the screen: bring the picked one to the middle.
    const row = list.current;
    const tab = row?.querySelectorAll<HTMLElement>("[role=tab]")[i];
    if (row && tab) row.scrollTo({ left: tab.offsetLeft - (row.clientWidth - tab.offsetWidth) / 2, behavior: "smooth" });
    return tab;
  };
  const onKey = (e: KeyboardEvent) => {
    const next = { ArrowRight: (at + 1) % TABS.length, ArrowLeft: (at + TABS.length - 1) % TABS.length, Home: 0, End: TABS.length - 1 }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    pick(next)?.focus({ preventScroll: true });
  };
  const tab = TABS[at];
  const [name, text] = t.roles[tab.id];
  return (
    <>
      <div className="stage relative flex w-full flex-col items-center overflow-hidden rounded-[32px] px-4 pt-12 ring-1 ring-[var(--stage-line)] ring-inset sm:px-8 sm:pt-16">
        <div className="flex max-w-[640px] flex-col items-center gap-3 text-center">
          <h2 id="product-title" className="text-[clamp(32px,4.4vw,56px)] leading-[1.08] font-bold tracking-[-0.04em] text-balance text-[var(--stage-ink)]">
            {t.title[0]} <span className="text-[var(--stage-accent)]">{t.title[1]}</span>
          </h2>
          <p className="text-[16px] leading-relaxed text-balance text-muted sm:text-[18px]">{t.lead}</p>
        </div>

        <div ref={list} role="tablist" aria-label={t.pick} onKeyDown={onKey} className="relative mt-8 max-w-full overflow-x-auto rounded-full bg-[var(--stage-track)] p-1 [scrollbar-width:none]">
          <div className="relative grid w-max grid-cols-5">
            <span aria-hidden className="absolute inset-y-0 left-0 w-1/5 rounded-full bg-[var(--stage-tab)] shadow-[0_1px_3px_rgb(0_0_0/0.12)] transition-transform duration-500 ease-[var(--ease-out)]" style={{ transform: `translateX(${at * 100}%)` }} />
            {TABS.map(({ id, Icon }, i) => (
              <button
                key={id}
                type="button"
                role="tab"
                id={`tab-${id}`}
                aria-selected={i === at}
                aria-controls="screen"
                tabIndex={i === at ? 0 : -1}
                onClick={() => pick(i)}
                className={`relative flex h-11 cursor-pointer items-center justify-center gap-1.5 rounded-full px-2.5 text-[14px] font-medium whitespace-nowrap transition-colors duration-300 -outline-offset-2 focus-visible:outline-2 focus-visible:outline-brand lg:gap-2 lg:px-5 lg:text-[15px] ${i === at ? "text-[var(--stage-on)]" : "text-muted hover:text-[var(--stage-ink)]"}`}
              >
                <Icon className="size-4 shrink-0" aria-hidden />
                {t.roles[id][0]}
              </button>
            ))}
          </div>
        </div>

        <div id="screen" role="tabpanel" aria-labelledby={`tab-${tab.id}`} className="flex w-full flex-col items-center">
          <p key={tab.id} className="anim-swap mt-5 min-h-[3em] max-w-[720px] text-center text-[15px] leading-normal text-balance text-muted sm:min-h-[1.5em] sm:text-[16px]">
            {text}
          </p>
          <div className="relative mt-8 w-full lg:w-[88%]">
            <div aria-hidden className="anim-breathe pointer-events-none absolute -inset-x-[14%] -top-[22%] bottom-0 bg-[radial-gradient(closest-side,var(--stage-glow),transparent)]" />
            {/* It stands on the lower edge of the stage, which cuts it off. */}
            <div data-window className="relative overflow-hidden rounded-t-[18px] bg-paper shadow-[0_24px_70px_-20px_var(--stage-shade)] ring-1 ring-[var(--stage-line)]">
              <div className="flex h-11 items-center gap-1.5 border-b border-[var(--stage-line)] pr-1.5 pl-4">
                {[0, 1, 2].map((i) => (
                  <span key={i} aria-hidden className="size-2.5 rounded-full bg-ink/20" />
                ))}
                <button type="button" onClick={() => full.current?.showModal()} className="ml-auto flex h-8 cursor-pointer items-center gap-2 rounded-full px-3 text-[13px] font-medium text-muted transition-colors hover:bg-ink/[0.06] hover:text-ink focus-visible:outline-2 focus-visible:outline-brand pointer-coarse:h-11">
                  <Maximize2 className="size-3.5" aria-hidden />
                  {t.expand}
                </button>
              </div>
              <div className="relative aspect-[4/3] w-full overflow-hidden bg-page sm:aspect-[16/9]">
                <Outline />
                {TABS.map((x, i) => (
                  <div key={x.id} aria-hidden={i !== at} className={`absolute inset-x-0 top-0 origin-top transition-[opacity,scale] duration-600 ease-[var(--ease-out)] ${i === at ? "" : "scale-[1.03] opacity-0"}`}>
                    {/* On a phone the whole page would be too small to read: show its left part, larger. */}
                    <Screen tab={x} alt={i === at ? `${name}: ${text}` : ""} sizes="(min-width: 1024px) 970px, (min-width: 640px) 92vw, 640px" className="w-[180%] max-w-none sm:w-full" />
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>

      <p className="pt-5 text-center text-[14px] text-muted">{t.note}</p>

      <dialog ref={full} aria-labelledby="full-title" onClick={(e) => e.target === e.currentTarget && e.currentTarget.close()} className="m-auto max-h-[92dvh] w-[min(1360px,calc(100vw-2rem))] max-w-none overflow-hidden rounded-[20px] bg-paper text-ink backdrop:bg-black/60 open:flex open:flex-col">
        <div className="flex h-14 shrink-0 items-center justify-between border-b border-line pr-1.5 pl-5">
          <p id="full-title" className="font-semibold">
            {name}
          </p>
          <button type="button" aria-label={t.close} onClick={() => full.current?.close()} className="flex size-11 cursor-pointer items-center justify-center rounded-full transition-colors hover:bg-ink/[0.07] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand">
            <X className="size-5" aria-hidden />
          </button>
        </div>
        <div tabIndex={0} role="region" aria-labelledby="full-title" key={tab.id} className="overflow-auto overscroll-contain -outline-offset-2 focus-visible:outline-2 focus-visible:outline-brand">
          <Screen tab={tab} alt={`${name}: ${text}`} sizes="(min-width: 960px) 1360px, 900px" className="w-full min-w-[900px]" />
        </div>
      </dialog>
    </>
  );
}
