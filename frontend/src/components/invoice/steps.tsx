import { CheckIcon } from "../icons";

/** The three steps at the top of the page: upload, check, download. */
export function Steps({ step }: { step: number }) {
  return (
    <ol aria-label="Алхмууд" className="grid grid-cols-1 gap-2 sm:grid-cols-3">
      {["Нэхэмжлэхээ оруулна", "Анхаарах мөрүүдийг нягтална", "Excel татаж авна"].map((label, idx) => {
        const n = idx + 1;
        const current = n === step;
        const done = n < step;
        return (
          <li
            key={label}
            aria-current={current ? "step" : undefined}
            className={`flex items-center gap-2.5 rounded-2xl px-4 py-2.5 text-sm ${
              current ? "bg-brand/10 font-semibold text-brand" : done ? "bg-ink/[0.03] text-ink/70" : "bg-ink/[0.03] text-ink/50"
            }`}
          >
            <span
              className={`flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                current ? "bg-brand text-on-brand" : done ? "bg-brand/15 text-brand" : "bg-ink/10 text-ink/60"
              }`}
            >
              {done ? <CheckIcon className="size-3.5" /> : n}
            </span>
            {label}
          </li>
        );
      })}
    </ol>
  );
}
