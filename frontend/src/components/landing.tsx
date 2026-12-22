import type { ReactNode } from "react";
import results from "@/lib/eval-results.json";
import { COPY, type Copy, type Lang } from "@/lib/landing-copy";
import { TAX_GOODS } from "@/lib/landing-tax";
import { rateOf, TARIFF_DATE } from "@/lib/tariff";
import { Closing } from "./landing/closing";
import { FloatingBar } from "./landing/floating-bar";
import { Fold } from "./landing/fold";
import { Footer } from "./landing/footer";
import { Hero } from "./landing/hero";
import { InvoiceStory } from "./landing/invoice-story";
import { Languages } from "./landing/languages";
import { Tilt } from "./landing/magnetic";
import { Papers, Preflight, Review } from "./landing/previews";
import { ScrollEffects } from "./landing/scroll-effects";
import { Showcase } from "./landing/showcase";
import { TaxCard } from "./landing/tax-card";
import { LiveDemo } from "./live-demo";

const H2 = "text-[clamp(34px,6vw,84px)] leading-[1.02] font-bold tracking-[-0.05em] text-balance";
const WIDE = "mx-auto w-full max-w-[1240px] px-5 sm:px-10";
const TALL = "py-24 sm:py-32";

/** 6-digit codes and 8-digit codes, chapter notes (README, gaali.mn), and the languages goods are read in. */
const NUMBERS = [5613, 6484, 94, 4];

function Head({ title, text }: { title: string; text: string }) {
  return (
    <div className="relative flex flex-col gap-2">
      <h3 className="text-[23px] leading-tight font-bold tracking-[-0.03em]">{title}</h3>
      <p className="max-w-[460px] text-[16px] leading-relaxed text-muted">{text}</p>
    </div>
  );
}

function Features({ t, lang }: { t: Copy["features"]; lang: Lang }) {
  const on = new Date(TARIFF_DATE);
  // Only goods whose rates are known: a tax is never guessed.
  const taxed = TAX_GOODS.flatMap((g) => {
    const [duty, vat] = [rateOf(g.code, "mfn", on), rateOf(g.code, "vat", on)];
    return duty && vat ? [{ ...g, duty: duty.value, vat: vat.value }] : [];
  });
  const body = (x: ReactNode) => <div className="relative mt-auto">{x}</div>;
  return (
    <section id="features" aria-labelledby="features-title" className="w-full bg-band">
      <div className={`${WIDE} ${TALL} flex flex-col gap-12 sm:gap-16`}>
        <h2 id="features-title" data-words className={H2}>
          {t.title}
        </h2>
        <ul className="grid gap-4 md:grid-cols-2 lg:grid-cols-12">
          <Tilt className="md:col-span-2 lg:col-span-12 lg:flex-row lg:items-start lg:gap-12">
            <div className="lg:flex-1">
              <Head {...t.code} />
            </div>
            <div lang="mn" className="relative lg:w-[68%]">
              <LiveDemo />
            </div>
          </Tilt>
          <Tilt className="lg:col-span-4">
            <Head {...t.papers} />
            {body(<Papers t={t.papers} />)}
          </Tilt>
          <Tilt className="lg:col-span-4">
            <Head {...t.languages} />
            {body(<Languages t={t.languages} />)}
          </Tilt>
          <Tilt className="lg:col-span-4">
            <Head {...t.review} />
            {body(<Review t={t.review} lang={lang} />)}
          </Tilt>
          <Tilt className="lg:col-span-5">
            <Head {...t.check} />
            {body(<Preflight t={t.check} lang={lang} />)}
          </Tilt>
          <Tilt className="md:col-span-2 lg:col-span-7">
            <Head {...t.tax} />
            {body(<TaxCard t={t.tax} goods={taxed} date={TARIFF_DATE} />)}
          </Tilt>
        </ul>
      </div>
    </section>
  );
}

type Result = (typeof results)[number];

/** Both measured sets, each with what it was measured on: neither number stands for every product. */
function Research({ t }: { t: Copy["research"] }) {
  const mn = results.find((x) => x.n8 > 0);
  const en = results.find((x) => x.n8 === 0);
  if (!mn || !en) return null;
  const bars = (r: Result) => [
    { name: t.bars.right6, right: r.right6, of: r.n },
    ...(r.n8 ? [{ name: t.bars.right8, right: r.right8, of: r.n8 }] : []),
    { name: t.bars.ready, right: r.ready, of: r.n },
    { name: t.bars.readyRight, right: r.n8 ? r.readyRight8 : r.readyRight6, of: r.ready },
  ];
  const sets = [
    { r: mn, words: t.mn, share: Math.round((100 * mn.right8) / mn.n8) },
    { r: en, words: t.en, share: Math.round((100 * en.right6) / en.n) },
  ];
  return (
    <div className="border-b border-ink/20">
      {sets.map(({ r, words, share }, i) => (
        <Fold
          key={r.name}
          open={i === 0}
          head={
            <span className="flex flex-1 flex-col gap-x-10 gap-y-2 sm:flex-row sm:items-center">
              <span className="tabular w-[190px] shrink-0 text-[64px] leading-none font-bold tracking-[-0.05em] sm:text-[84px]">
                <span className="sr-only">{share}%</span>
                <span aria-hidden>
                  <span data-count={share}>{share}</span>%
                </span>
              </span>
              <span className="flex flex-col gap-1">
                <span className="text-[20px] font-bold tracking-[-0.025em] sm:text-[24px]">{words.title}</span>
                <span className="text-[15px] text-muted sm:text-[16px]">{words.text(r.n)}</span>
              </span>
            </span>
          }
        >
          <div className="grid gap-8 pb-10 sm:pl-[230px] lg:grid-cols-[1.4fr_1fr] lg:gap-14">
            <dl className="tabular flex flex-col gap-4 text-[15px]">
              {bars(r).map((b) => (
                <div key={b.name} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2">
                  <dt>{b.name}</dt>
                  <dd className="font-semibold">
                    {b.right} / {b.of}
                  </dd>
                  <span aria-hidden className="h-2 w-full overflow-hidden rounded-full bg-ink/10">
                    <span className="anim-bar block h-full origin-left rounded-full bg-brand" style={{ width: `${(100 * b.right) / b.of}%` }} />
                  </span>
                </div>
              ))}
            </dl>
            <p className="text-[15px] leading-relaxed text-muted">{words.limit}</p>
          </div>
        </Fold>
      ))}
      <Fold head={<span className="text-[20px] font-bold tracking-[-0.025em] sm:text-[24px]">{t.how.title}</span>}>
        <p className="max-w-[720px] pb-10 text-[16px] leading-relaxed text-muted">{t.how.text(mn.date, mn.model)}</p>
      </Fold>
    </div>
  );
}

export function Landing({ lang }: { lang: Lang }) {
  const t = COPY[lang];
  // With the one-click demo login on, trying it is one step away; without it, a person has to be asked.
  const tryHref = process.env.JINCHIN_DEMO_LOGIN === "1" ? "/login" : "/contact";
  return (
    // Edge to edge, and up under the top bar: takes back the padding that the layout gives every page.
    <div data-landing lang={lang} className="-mx-4 mt-[calc(-2rem-var(--top))] -mb-8 flex w-[calc(100%+2rem)] flex-col items-center sm:-mx-6 sm:w-[calc(100%+3rem)]">
      <FloatingBar />
      <Hero t={t.hero} tryHref={tryHref} />

      <ScrollEffects>
        <section aria-labelledby="numbers-title" className="w-full border-y border-line bg-ground">
          <h2 id="numbers-title" className="sr-only">
            {t.numbers.title}
          </h2>
          <dl className={`${WIDE} grid grid-cols-2 gap-y-10 py-12 text-center sm:py-14 lg:grid-cols-4`}>
            {NUMBERS.map((n, i) => (
              <div key={n} className="flex flex-col justify-center gap-2.5 border-line px-3 even:border-l lg:not-first:border-l">
                <dt className="order-2 text-[14px] leading-snug text-muted sm:text-[16px]">{t.numbers.items[i]}</dt>
                <dd className="tabular text-[clamp(40px,4vw,54px)] leading-none font-semibold tracking-[-0.04em]">
                  <span className="sr-only">{n.toLocaleString("en-US")}</span>
                  <span aria-hidden data-count={n}>
                    {n.toLocaleString("en-US")}
                  </span>
                </dd>
              </div>
            ))}
          </dl>
        </section>
      </ScrollEffects>

      <InvoiceStory t={t.how} lang={lang} />

      <ScrollEffects>
        <Features t={t.features} lang={lang} />

        <section id="product" aria-labelledby="product-title" className="w-full scroll-mt-20 bg-ground">
          <div className={`${WIDE} flex flex-col items-center pt-20 sm:pt-24`}>
            <Showcase t={t.product} />
          </div>
        </section>

        <section id="research" aria-labelledby="research-title" className="w-full bg-ground">
          <div className={`${WIDE} ${TALL} flex flex-col gap-12 sm:gap-16`}>
            <div className="flex flex-col gap-5">
              <h2 id="research-title" data-words className={H2}>
                {t.research.title}
              </h2>
              <p className="max-w-[560px] text-[17px] leading-relaxed text-muted sm:text-[19px]">{t.research.lead}</p>
            </div>
            <Research t={t.research} />
          </div>
        </section>

        <section id="privacy" aria-labelledby="privacy-title" className="w-full scroll-mt-28 bg-ground">
          <div className={`${WIDE} grid gap-12 pb-24 sm:pb-32 lg:grid-cols-[1fr_1.3fr] lg:gap-16`}>
            <h2 id="privacy-title" data-words className="text-[clamp(32px,4.4vw,60px)] leading-[1.04] font-bold tracking-[-0.045em] text-balance">
              {t.trust.title}
            </h2>
            <div className="border-b border-ink/20">
              {t.trust.items.map((x, i) => (
                <Fold key={x.q} name="privacy" open={i === 0} head={<span className="text-[18px] leading-snug font-semibold tracking-[-0.02em] sm:text-[21px]">{x.q}</span>}>
                  <p className="max-w-[600px] pb-7 text-[16px] leading-relaxed text-muted">{x.a}</p>
                </Fold>
              ))}
            </div>
          </div>
        </section>

        <Closing t={t.end} tryHref={tryHref} />
      </ScrollEffects>
      <Footer t={t} />
    </div>
  );
}
