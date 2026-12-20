import { useEffect, useState } from "react";
import { STATE_LABEL, type RowState } from "@/lib/rows";
import { AlertIcon, CheckIcon } from "../icons";

/** Digits roll in on short reels, left to right, like a departure board. */
export function CodeReveal({ code }: { code: string }) {
  return (
    <p className="tabular text-[19px] leading-[1.2] font-bold" aria-label={code}>
      {[...code].map((ch, k) => {
        const delay = { animationDelay: `${60 + k * 55}ms` };
        if (!/\d/.test(ch))
          return (
            <span key={k} className="anim-fade-in" style={delay} aria-hidden>
              {ch}
            </span>
          );
        const t = Number(ch);
        return (
          <span key={k} className="flap" aria-hidden>
            <span className="flap-reel" style={delay}>
              {Array.from({ length: 7 }, (_, j) => (
                <span key={j}>{(t + 4 + j) % 10}</span>
              ))}
            </span>
          </span>
        );
      })}
    </p>
  );
}

export function StatusChip({ state, stamp }: { state: RowState | "pending"; stamp?: boolean }) {
  const s = stamp ? "anim-stamp " : "";
  if (state === "pending")
    return (
      <span className="inline-flex items-center gap-1.5 text-xs text-ink/55">
        <span className="size-1.5 animate-pulse rounded-full bg-brand" aria-hidden />
        Код хайж байна…
      </span>
    );
  if (state === "ready")
    return (
      <span className={`${s}inline-flex items-center gap-1 rounded-full bg-brand/10 px-2.5 py-1 text-xs font-semibold text-brand`}>
        <CheckIcon className="size-3.5" /> {STATE_LABEL.ready}
      </span>
    );
  if (state === "check")
    return (
      <span className={`${s}inline-flex items-center gap-1 rounded-full bg-warn/10 px-2.5 py-1 text-xs font-semibold text-warn`}>
        <AlertIcon className="size-3.5" /> {STATE_LABEL.check}
      </span>
    );
  return <span className="inline-flex rounded-full bg-ink/[0.06] px-2.5 py-1 text-xs font-semibold text-ink/70">Ахлах хянана</span>;
}

/** Shown while the server's request limit (HTTP 429) is being waited out. */
export function BusyNotice({ until }: { until: number }) {
  const [left, setLeft] = useState<number | null>(null);
  useEffect(() => {
    const tick = () => setLeft(Math.max(0, Math.ceil((until - Date.now()) / 1000)));
    const first = setTimeout(tick);
    const timer = setInterval(tick, 1000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [until]);
  return (
    <div className="flex items-start gap-2 rounded-2xl border border-ink/15 bg-paper px-4 py-3 text-sm">
      <AlertIcon className="mt-0.5 size-4 shrink-0 text-warn" />
      <p>
        <span role="status">Хэт олон удаа хандсан тул түр хүлээж байна. Дараа нь автоматаар үргэлжилнэ.</span>{" "}
        {left !== null && (
          <span className="tabular font-semibold" aria-hidden>
            {left} сек
          </span>
        )}
      </p>
    </div>
  );
}
