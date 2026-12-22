"use client";
import { ChevronDown, ChevronRight } from "lucide-react";
import Link from "next/link";
import type { Copy } from "@/lib/landing-copy";
import { HeroGlobe } from "./hero-globe";
import { Magnetic } from "./magnetic";

const CTA = "flex h-14 items-center justify-center gap-1.5 rounded-full px-7 text-[16px] font-semibold whitespace-nowrap outline-offset-2 transition-colors focus-visible:outline-2 focus-visible:outline-brand";
const MAIN = `${CTA} bg-brand text-on-brand hover:bg-brand-strong`;
const SECOND = `${CTA} text-ink ring-[1.5px] ring-ink/60 ring-inset hover:bg-ink/10`;

export function Hero({ t, tryHref }: { t: Copy["hero"]; tryHref: string }) {
  return (
    <section className="relative w-full overflow-hidden bg-ground bg-[image:radial-gradient(55%_60%_at_68%_45%,color-mix(in_srgb,var(--halo)_24%,transparent),transparent),radial-gradient(70%_40%_at_50%_108%,color-mix(in_srgb,var(--halo)_18%,transparent),transparent)]">
      <div className="mx-auto grid min-h-svh max-w-[1240px] items-center gap-x-6 px-5 pt-[88px] pb-20 sm:px-10 lg:grid-cols-[1.05fr_1fr] sm:landscape:grid-cols-[1.05fr_1fr]">
        <div className="relative z-10 flex flex-col items-start gap-6 max-lg:portrait:order-2">
          <h1 className="text-[clamp(36px,5vw,76px)] leading-[1.06] font-bold tracking-[-0.045em] text-balance">
            <span className="block overflow-hidden pb-[0.18em]">
              <span className="anim-line block">{t.title}</span>
            </span>
          </h1>
          <p className="anim-rise max-w-[520px] text-[18px] leading-relaxed text-muted sm:text-[21px]" style={{ animationDelay: "200ms" }}>
            {t.lead}
          </p>
          <div className="anim-rise mt-3 flex flex-wrap gap-3" style={{ animationDelay: "320ms" }}>
            <Magnetic>
              <Link href={tryHref} className={MAIN}>
                {t.see}
                <ChevronRight className="-mr-1.5 size-5" aria-hidden />
              </Link>
            </Magnetic>
            <Magnetic>
              <Link href="/login" className={SECOND}>
                {t.login}
                <ChevronRight className="-mr-1.5 size-5" aria-hidden />
              </Link>
            </Magnetic>
          </div>
        </div>
        <div className="relative h-[44svh] w-full max-lg:portrait:order-1 sm:landscape:h-[min(82svh,760px)] sm:landscape:order-2 lg:h-[min(82svh,760px)]">
          {/* Wider than its column: the glow must not be cut at the sides. */}
          <div className="absolute inset-y-0 -inset-x-5 sm:-inset-x-10 lg:-inset-x-24">
            <HeroGlobe />
          </div>
        </div>
      </div>
      <ChevronDown aria-hidden className="absolute bottom-5 left-1/2 size-9 -translate-x-1/2 text-ink/60 motion-safe:animate-bounce max-lg:hidden" strokeWidth={1.25} />
    </section>
  );
}
