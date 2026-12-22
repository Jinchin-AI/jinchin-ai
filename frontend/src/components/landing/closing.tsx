import { ArrowUpRight } from "lucide-react";
import Link from "next/link";
import type { Copy } from "@/lib/landing-copy";
import { Magnetic } from "./magnetic";

// The top of a globe seen from over the Indian Ocean, 1240 wide. public/landing/globe.svg holds its dots (land only, from
// data/globe.json); these are great circles to Ulaanbaatar, worked out in the same view. A picture, not a second 3D scene.
const ROUTES = [
  { from: "Shanghai", d: "M814 233L809 221L804 210L798 199L793 189L786 179L780 169L773 160L766 152L758 144L751 137L743 131L735 125L727 120L719 116L711 113L703 110L695 108L686 107L678 106L670 107" },
  { from: "Moscow", d: "M311 90L320 72L331 56L343 41L357 29L373 19L389 10L407 4L426 -1L445 -3L465 -3L486 -1L507 3L528 9L550 18L571 28L592 40L613 54L633 70L652 88L670 107" },
  { from: "Tokyo", d: "M941 208L933 194L925 182L915 170L904 158L893 148L880 138L867 129L854 121L840 114L825 108L810 103L795 99L780 97L764 95L748 94L732 94L717 96L701 98L685 102L670 107" },
  { from: "Istanbul", d: "M178 196L184 169L194 143L207 119L223 97L241 77L262 60L286 45L311 33L339 23L367 16L397 12L428 11L459 14L491 18L523 26L554 37L585 51L615 67L643 86L670 107" },
  { from: "Busan", d: "M866 205L860 194L852 183L845 173L837 164L828 155L819 147L810 139L800 132L790 126L779 121L769 116L758 112L747 108L736 106L725 104L714 103L703 103L692 103L681 105L670 107" },
  { from: "Guangzhou", d: "M751 302L749 286L747 270L744 255L741 240L738 226L735 212L731 199L728 186L723 175L719 164L715 154L710 144L705 136L701 129L696 122L691 117L685 113L680 110L675 108L670 107" },
];
const UB = { x: 670, y: 107 };

const BUTTON = "flex h-[50px] items-center justify-center gap-1.5 rounded-full px-6 text-[16px] font-semibold whitespace-nowrap outline-offset-2 transition-colors focus-visible:outline-2 focus-visible:outline-brand";

function Horizon() {
  return (
    <div aria-hidden className="pointer-events-none absolute bottom-[-110px] left-1/2 h-[330px] w-[1240px] -translate-x-1/2 sm:bottom-[-135px]">
      <div className="absolute inset-x-0 top-0 h-[1240px] rounded-full bg-[radial-gradient(closest-side,transparent_82%,color-mix(in_srgb,var(--halo)_13%,transparent))] shadow-[0_-18px_90px_-10px_color-mix(in_srgb,var(--halo)_38%,transparent)]" />
      <div className="absolute inset-0 bg-brand opacity-45 [mask:url(/landing/globe.svg)_center/100%_100%_no-repeat]" />
      <svg viewBox="0 0 1240 330" className="absolute inset-0 size-full overflow-visible" fill="none" stroke="var(--brand)" strokeLinecap="round">
        {ROUTES.map((r, i) => (
          <g key={r.from}>
            <path d={r.d} strokeWidth="1" opacity="0.28" />
            <path d={r.d} strokeWidth="2.25" pathLength="1" strokeDasharray="0.16 2" className="anim-route" style={{ animationDelay: `${i * 0.9}s` }} />
          </g>
        ))}
        <circle {...{ cx: UB.x, cy: UB.y }} r="4.5" fill="var(--brand)" stroke="none" />
        <circle {...{ cx: UB.x, cy: UB.y }} r="9" opacity="0.45" />
      </svg>
    </div>
  );
}

export function Closing({ t, tryHref }: { t: Copy["end"]; tryHref: string }) {
  return (
    <section aria-labelledby="end-title" className="relative isolate w-full overflow-hidden border-t border-line bg-ground bg-[image:radial-gradient(50%_85%_at_50%_100%,color-mix(in_srgb,var(--halo)_13%,transparent),transparent)]">
      <Horizon />
      <div className="relative mx-auto flex max-w-[860px] flex-col items-center px-5 pt-16 pb-[136px] text-center sm:pt-20 sm:pb-[124px]">
        <h2 id="end-title" data-words className="text-[clamp(32px,4.4vw,56px)] leading-[1.1] font-bold tracking-[-0.025em] text-balance">
          {t.title[0]} <span className="text-[var(--stage-accent)] sm:block">{t.title[1]}</span>
        </h2>
        <p className="mt-4 max-w-[560px] text-[16px] sm:max-w-none leading-relaxed text-balance text-muted sm:text-[18px]">{t.text}</p>
        <div className="mt-7 flex flex-wrap justify-center gap-3">
          <Magnetic>
            <Link href={tryHref} className={`${BUTTON} bg-brand text-on-brand hover:bg-brand-strong`}>
              {t.see}
              <ArrowUpRight className="size-5" aria-hidden />
            </Link>
          </Magnetic>
          {/* Without the demo login, the first button already leads to this form. */}
          {tryHref !== "/contact" && (
            <Magnetic>
              <Link href="/contact" className={`${BUTTON} bg-paper text-ink ring-1 ring-ink/20 ring-inset hover:ring-ink/45`}>
                {t.contact}
              </Link>
            </Magnetic>
          )}
        </div>
      </div>
    </section>
  );
}
