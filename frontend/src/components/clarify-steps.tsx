import type { ClarifyStep, CodeLabel } from "@/lib/clarify";

function Code({ label, was }: { label: CodeLabel; was?: boolean }) {
  return (
    <span className={was ? "text-ink/60" : "text-ink/85"}>
      <span className="sr-only">{was ? "Өмнөх код: " : "Шинэ код: "}</span>
      <span className="tabular font-semibold">{label.code}</span> {label.name}
    </span>
  );
}

/** The answers given so far, each with the code before and after it. */
export function ClarifySteps({ steps }: { steps: ClarifyStep[] }) {
  if (steps.length === 0) return null;
  return (
    <ol aria-label="Таны хариулт" className="flex flex-col gap-2 text-xs">
      {steps.map((s, i) => (
        <li key={i} className="flex flex-col gap-0.5 border-l-2 border-brand/40 pl-2.5">
          <span className="break-words text-ink/60">
            {s.question} <span className="font-semibold text-brand">«{s.answer}»</span>
          </span>
          {s.from.code === s.to.code ? (
            <span className="text-ink/75">
              Код өөрчлөгдөөгүй: <Code label={s.to} />
            </span>
          ) : (
            <span className="break-words">
              <Code label={s.from} was /> <span aria-hidden>→</span> <Code label={s.to} />
            </span>
          )}
        </li>
      ))}
    </ol>
  );
}

/** Shown while an answer is being processed. */
export function Answering({ answer }: { answer: string }) {
  return (
    <p role="status" className="inline-flex items-center gap-2 text-xs font-medium text-brand">
      <span className="size-1.5 shrink-0 animate-pulse rounded-full bg-brand" aria-hidden />
      <span className="min-w-0 break-words">«{answer}» гэсэн хариултаар кодыг дахин тодорхойлж байна…</span>
    </p>
  );
}

export type ClarifyFailure = { answer: string; message: string; canRetry: boolean };

export function ClarifyError({ failure, onRetry }: { failure: ClarifyFailure; onRetry?: () => void }) {
  return (
    <div role="alert" className="flex flex-wrap items-center gap-2 text-xs text-warn">
      <span className="min-w-0 break-words">
        «{failure.answer}» гэсэн хариултаар кодыг дахин тодорхойлж чадсангүй. {failure.message}
      </span>
      {failure.canRetry && onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="rounded-full border border-warn/50 bg-paper px-3 py-1 font-semibold hover:bg-warn/10 focus-visible:outline-2 focus-visible:outline-brand"
        >
          Дахин оролдох
        </button>
      )}
    </div>
  );
}
