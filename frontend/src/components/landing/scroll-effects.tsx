"use client";
// Scroll effects of the sections under the pinned scenes. The sections are plain server-rendered markup, complete without
// this file; it finds them by their data attributes. Nothing runs with "reduce motion".
import { useEffect, useRef, type ReactNode } from "react";

export function ScrollEffects({ children }: { children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let gone = false;
    let undo = () => {};
    (async () => {
      if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      const [{ gsap }, { ScrollTrigger }, { SplitText }] = await Promise.all([import("gsap"), import("gsap/ScrollTrigger"), import("gsap/SplitText"), document.fonts.ready]);
      if (gone || !root.current) return;
      gsap.registerPlugin(ScrollTrigger, SplitText);
      const ctx = gsap.context(() => {
        // Big headings rise word by word from behind their own line.
        gsap.utils.toArray<HTMLElement>("[data-words]").forEach((el) => {
          SplitText.create(el, {
            type: "words",
            mask: "words",
            // The masks would cut the tails of letters like "у" and "ү".
            wordsClass: "pb-[0.24em]",
            onSplit: (t) => {
              gsap.set(t.masks, { marginBottom: "-0.24em" });
              return gsap.from(t.words, { yPercent: 110, duration: 1.1, stagger: 0.06, ease: "expo.out", scrollTrigger: { trigger: el, start: "top 88%", once: true } });
            },
          });
        });
        // The product's window comes up out of the lower edge of its stage.
        gsap.utils.toArray<HTMLElement>("[data-window]").forEach((el) => {
          gsap.fromTo(el, { yPercent: 22, scale: 0.94, transformOrigin: "50% 100%" }, { yPercent: 0, scale: 1, ease: "none", scrollTrigger: { trigger: el.parentElement, start: "top bottom", end: "top 50%", scrub: 0.6 } });
        });
        // Large text rises into place.
        gsap.utils.toArray<HTMLElement>("[data-rise]").forEach((el) => {
          gsap.from(el, { opacity: 0, y: 56, duration: 1.1, ease: "expo.out", scrollTrigger: { trigger: el, start: "top 88%", once: true } });
        });
        // Cards come up one after another, row by row.
        gsap.set("[data-card]", { opacity: 0, y: 70 });
        ScrollTrigger.batch("[data-card]", {
          start: "top 90%",
          once: true,
          onEnter: (cards) => gsap.to(cards, { opacity: 1, y: 0, duration: 1.1, stagger: 0.09, ease: "expo.out" }),
        });
        // A number counts up to itself.
        gsap.utils.toArray<HTMLElement>("[data-count]").forEach((el) => {
          const n = { v: 0 };
          const to = Number(el.dataset.count);
          gsap.to(n, {
            v: to,
            duration: 1.2,
            ease: "expo.out",
            scrollTrigger: { trigger: el, start: "top 85%", once: true },
            onUpdate: () => void (el.textContent = Math.round(n.v).toLocaleString("en-US")),
          });
        });
      }, root.current);
      // A row that opens or closes moves everything under it: measure again once it has.
      const el = root.current;
      let wait = 0;
      const moved = () => {
        clearTimeout(wait);
        wait = window.setTimeout(() => ScrollTrigger.refresh(), 500);
      };
      el.addEventListener("toggle", moved, true);
      undo = () => {
        clearTimeout(wait);
        el.removeEventListener("toggle", moved, true);
        ctx.revert();
      };
    })();
    return () => {
      gone = true;
      undo();
    };
  }, []);

  return (
    <div ref={root} className="flex w-full flex-col items-center">
      {children}
    </div>
  );
}
