"use client";
// Motion (motion.dev), in its small build: only what fades and moves. With "reduce motion" things fade but do not move.
import { domAnimation, LazyMotion, MotionConfig } from "motion/react";
import * as m from "motion/react-m";
import type { ReactNode } from "react";
import { formatNatCode } from "@/lib/hs";

export { m };

/** Seconds between two pairs of digits, and between the meanings that go with them. */
export const BEAT = 0.12;
export const EASE = [0.2, 0.8, 0.2, 1] as const;

export function Moving({ children }: { children: ReactNode }) {
  return (
    <LazyMotion features={domAnimation} strict>
      <MotionConfig reducedMotion="user">{children}</MotionConfig>
    </LazyMotion>
  );
}

/** A 6- or 8-digit code that arrives pair by pair: chapter, heading, subheading, national code. Under a second, once. */
export function CodeArrives({ code }: { code: string }) {
  const text = formatNatCode(code);
  return (
    <span className="whitespace-nowrap">
      <span className="sr-only">{text}</span>
      <span aria-hidden>
        {(code.match(/../g) ?? []).map((pair, i) => (
          <m.span
            key={i}
            className="inline-block"
            initial={{ opacity: 0, y: "0.35em" }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, delay: i * BEAT, ease: EASE }}
          >
            {i > 1 ? `.${pair}` : pair}
          </m.span>
        ))}
      </span>
    </span>
  );
}
