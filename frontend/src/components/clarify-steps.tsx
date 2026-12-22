import { useEffect, useState } from "react";
import type { ClarifyStep, CodeLabel } from "@/lib/clarify";

function Code({ label, was }: { label: CodeLabel; was?: boolean }) {
  return (
    <span className={was ? "text-ink/65" : "text-ink/85"}>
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
          <span className="break-words text-ink/65">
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
/** What the server does with an answer, in order: search again with it, weigh the close codes, then answer. */
const THINKING = ["Хариултыг тань нэмж, барааг дахин хайж байна", "Ойролцоо кодуудыг GIR дүрмээр харьцуулж байна", "Код эсвэл дараагийн асуултыг бэлдэж байна"];

/** While the AI weighs an answer: a spinner and the step it is on, so the wait never looks frozen. */
export function Answering({ answer }: { answer: string }) {
  const [step, setStep] = useState(0);
  useEffect(() => {
    // Moves forward and stays on the last step; going round again would look like starting over.
    const id = window.setInterval(() => setStep((s) => Math.min(s + 1, THINKING.length - 1)), 1800);
    return () => clearInterval(id);
  }, []);
  return (
    <div role="status" className="anim-fade-in flex items-center gap-3 rounded-2xl bg-brand/[0.07] px-4 py-3">
      <span aria-hidden className="relative size-5 shrink-0">
        <span className="absolute inset-0 rounded-full border-2 border-brand/20" />
        <span className="absolute inset-0 animate-spin rounded-full border-2 border-transparent border-t-brand" />
      </span>
      <span className="flex min-w-0 flex-col">
        <span className="text-sm font-semibold text-brand">Жинчин AI бодож байна</span>
        <span key={step} className="anim-fade-in text-[13px] break-words text-ink/65">
          {THINKING[step]}…<span className="sr-only"> Хариулт: {answer}</span>
        </span>
      </span>
    </div>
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
