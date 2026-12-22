"use client";

import { useEffect, useState } from "react";
import { Ring, type Landed } from "./ring";

const NONE: Landed[] = [];

/** The tariff ring at rest on the start page: it keeps comparing neighbouring codes, as it does while an invoice is read. */
export function IdleRing() {
  const [glow, setGlow] = useState<string[]>([]);
  // The page's own content (the recent invoices, the upload) comes first; the ring follows.
  const [on, setOn] = useState(false);

  useEffect(() => {
    const id = window.setTimeout(() => setOn(true), 600);
    return () => clearTimeout(id);
  }, []);

  useEffect(() => {
    if (!on) return;
    let stopped = false;
    let timer = 0;
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    import("@/lib/tariff-codes").then(({ CODES }) => {
      if (stopped) return;
      const pick = () => {
        const at = Math.floor(Math.random() * (CODES.length - 16));
        setGlow(CODES.slice(at, at + 16));
      };
      pick();
      if (!calm) timer = window.setInterval(pick, 760);
    });
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [on]);

  return on ? <Ring glow={glow} landed={NONE} done={false} /> : null;
}
