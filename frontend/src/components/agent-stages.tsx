"use client";

import { useEffect, useState } from "react";
import { CheckIcon } from "./icons";

const CYRILLIC = /[Ѐ-ӿ]/;

/** The steps backend/agent.py runs for one item; translation only happens for Cyrillic text. */
export function agentStages(text: string): string[] {
  return [
    ...(CYRILLIC.test(text) ? ["Монгол тайлбарыг орчуулж байна"] : []),
    "5,613 кодоос ойролцоог хайж байна",
    "gaali.mn-ийн бүлгийн тайлбарыг уншиж байна",
    "Ангиллын дүрмээр кодыг сонгож байна",
  ];
}

function Spinner() {
  return <span className="size-3.5 shrink-0 animate-spin rounded-full border-2 border-brand/25 border-t-brand" aria-hidden />;
}

/** Walks through the agent's steps while a request is running; the last step waits for the answer. */
export function AgentStages({ text, layout = "line", stepMs = 900 }: { text: string; layout?: "line" | "list"; stepMs?: number }) {
  const stages = agentStages(text);
  const [n, setN] = useState(0);

  useEffect(() => {
    const id = setInterval(() => setN((v) => Math.min(v + 1, stages.length - 1)), stepMs);
    return () => clearInterval(id);
  }, [stages.length, stepMs]);

  if (layout === "line") {
    return (
      <span className="inline-flex items-center gap-2 text-xs text-brand">
        <Spinner />
        <span key={n} className="anim-fade-in">
          {stages[n]}
        </span>
        <span className="flex gap-1" aria-hidden>
          {stages.map((_, k) => (
            <span key={k} className={`size-1.5 rounded-full transition-colors ${k <= n ? "bg-brand" : "bg-ink/15"}`} />
          ))}
        </span>
      </span>
    );
  }

  return (
    <ol className="flex flex-col gap-2 text-sm">
      {stages.map((s, k) => (
        <li
          key={s}
          className={`flex items-center gap-2 transition-colors ${
            k < n ? "text-ink/60" : k === n ? "font-semibold text-ink" : "text-ink/35"
          }`}
        >
          {k < n ? (
            <CheckIcon className="size-3.5 shrink-0 text-brand" />
          ) : k === n ? (
            <Spinner />
          ) : (
            <span className="size-3.5 shrink-0 rounded-full border border-ink/20" aria-hidden />
          )}
          {s}
        </li>
      ))}
    </ol>
  );
}
