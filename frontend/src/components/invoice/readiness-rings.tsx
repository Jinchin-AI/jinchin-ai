import type { CSSProperties } from "react";
import type { Readiness } from "@/lib/readiness";

/** Outer to inner: what the border check counts on the way to a declaration. */
const RINGS = [
  { key: "codes", label: "Код бэлэн", r: 96, colour: "var(--brand)" },
  { key: "papers", label: "Тоо хэмжээ, үнэ, жин бүрэн", r: 72, colour: "var(--g2)" },
  { key: "ready", label: "Мэдүүлэхэд бэлэн", r: 48, colour: "var(--g3)" },
] as const;

/** Can this shipment cross the border? One ring per step, and the way to what is missing. */
export function ReadinessRings({ border, onOpen }: { border: Readiness; onOpen: () => void }) {
  const { total } = border;
  const label = RINGS.map((x) => `${x.label} ${border[x.key]}/${total}`).join(", ");
  return (
    <div className="anim-rise flex flex-wrap items-center gap-6 rounded-[28px] bg-paper p-5 pr-7 shadow-[var(--shadow)] ring-1 ring-line" style={{ animationDelay: "120ms" }}>
      <div role="img" aria-label={label} className="relative size-[156px] shrink-0">
        <svg viewBox="0 0 220 220" className="size-full -rotate-90" aria-hidden>
          {RINGS.map((x) => (
            <circle key={x.key} cx="110" cy="110" r={x.r} fill="none" strokeWidth="18" className="stroke-ink/[0.07]" />
          ))}
          {RINGS.map((x, k) => {
            const c = 2 * Math.PI * x.r;
            const part = total ? border[x.key] / total : 0;
            // A round cap draws a dot even for nothing done, so an empty ring gets no arc.
            return part > 0 ? (
              <circle
                key={x.key}
                cx="110"
                cy="110"
                r={x.r}
                fill="none"
                strokeWidth="18"
                strokeLinecap="round"
                strokeDasharray={c}
                className="anim-ring"
                style={{ stroke: x.colour, strokeDashoffset: c * (1 - part), "--c": c, animationDelay: `${k * 120}ms` } as CSSProperties}
              />
            ) : null;
          })}
        </svg>
        <span className={`tabular absolute inset-0 flex items-center justify-center font-bold tracking-[-0.03em] ${total > 99 ? "text-sm" : "text-xl"}`}>
          {border.ready}/{total}
        </span>
      </div>
      <div className="flex min-w-[200px] flex-1 flex-col gap-2.5">
        <p className="text-[15px] font-bold tracking-[-0.015em]">Хил давахад бэлэн үү?</p>
        {RINGS.map((x) => (
          <p key={x.key} className="flex items-center gap-2.5 text-sm">
            <span aria-hidden className="size-2.5 shrink-0 rounded-full" style={{ background: x.colour }} />
            <span className="flex-1 text-ink/65">{x.label}</span>
            <span className="tabular font-bold">
              {border[x.key]}/{total}
            </span>
          </p>
        ))}
        <button type="button" onClick={onOpen} className="mt-0.5 self-start text-sm font-semibold text-brand underline-offset-4 hover:underline">
          {border.ready === total ? "Шалгалтыг харах" : "Юу дутууг харах"}
        </button>
      </div>
    </div>
  );
}
