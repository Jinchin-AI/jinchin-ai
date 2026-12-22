"use client";

import { useId, useState } from "react";
import type { ClassifyResult } from "@/lib/api";
import { badgeInfo } from "@/lib/confidence";
import { AlertIcon, CheckIcon } from "./icons";

/** Icon + word, never colour alone; hover, focus or tap explains the status and the number.
    Below md the tooltip lines up with the parent row (which must be `relative`) so it stays on screen. */
export function ConfidenceBadge({ result, clarified, nat }: { result: ClassifyResult; clarified?: boolean; nat?: string | null }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const { ready, label, why, confidence } = badgeInfo(result, clarified, nat);

  return (
    <span className="inline-flex md:relative" onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}>
      <button
        type="button"
        aria-describedby={id}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onClick={() => setOpen(true)}
        onKeyDown={(e) => e.key === "Escape" && setOpen(false)}
        className={`inline-flex cursor-help items-center gap-1.5 rounded-full px-2.5 py-[5px] text-[13px] font-semibold outline-offset-2 focus-visible:outline-2 focus-visible:outline-brand ${
          ready ? "bg-brand/10 text-brand-strong" : "bg-warn/10 text-warn"
        }`}
      >
        {ready ? <CheckIcon /> : <AlertIcon />}
        {label}
      </button>
      <span
        id={id}
        role="tooltip"
        className={`absolute top-full left-0 z-20 w-64 max-w-[calc(100vw-5rem)] pt-2 ${open ? "" : "hidden"}`}
      >
        <span className="flex flex-col gap-1.5 rounded-xl border border-ink/15 bg-paper p-3 text-[13px] leading-5 text-ink shadow-lg">
          <span className="font-medium">{why}</span>
          <span className="text-ink/70">{confidence}</span>
        </span>
      </span>
    </span>
  );
}
