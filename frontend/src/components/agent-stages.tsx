"use client";

import { useEffect, useState } from "react";
import { CheckIcon } from "./icons";
import { useCalm } from "./use-calm";

const CYRILLIC = /[Ѐ-ӿ]/;

/** The steps backend/agent.py runs for one item; translation only happens for Cyrillic text. */
export function agentStages(text: string): string[] {
  return [
    ...(CYRILLIC.test(text) ? ["Барааны нэрийг орчуулж байна"] : []),
    "5,613 кодоос хайж байна",
    "gaali.mn-ийн бүлгийн тайлбарыг уншиж байна",
    "Ангиллын дүрмээр кодыг сонгож байна",
  ];
}

function Spinner() {
  return <span className="size-3.5 shrink-0 animate-spin rounded-full border-2 border-brand/25 border-t-brand" aria-hidden />;
}

const ALL = 5613;
const SHORTLIST = 15;

/** Walks through the agent's steps while a request is running; the last step waits for the answer. */
export function AgentStages({ text, layout = "line", stepMs = 900 }: { text: string; layout?: "line" | "list"; stepMs?: number }) {
  const stages = agentStages(text);
  const searchAt = stages.findIndex((s) => s.startsWith("5,613"));
  const [n, setN] = useState(0);
  const [count, setCount] = useState(ALL);
  const calm = useCalm();

  useEffect(() => {
    const id = setInterval(() => setN((v) => Math.min(v + 1, stages.length - 1)), stepMs);
    return () => clearInterval(id);
  }, [stages.length, stepMs]);

  // While searching, count the candidates down from every code to the agent's shortlist.
  useEffect(() => {
    if (calm || n !== searchAt) return;
    let raf = 0;
    const t0 = performance.now();
    const tick = (t: number) => {
      const p = Math.min(1, (t - t0) / (stepMs * 0.9));
      setCount(Math.round(ALL - (ALL - SHORTLIST) * (1 - Math.pow(1 - p, 3))));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [n, searchAt, stepMs, calm]);

  const shown = n < searchAt ? ALL : n > searchAt || calm ? SHORTLIST : count;
  const counter = (
    <span className="tabular rounded-full bg-brand/10 px-2 py-0.5 text-[11px] font-semibold text-brand-strong">
      {shown.toLocaleString("en-US")} код
    </span>
  );

  if (layout === "line") {
    return (
      <span className="inline-flex items-center gap-2 text-xs text-brand">
        <Spinner />
        <span key={n} className="anim-fade-in">
          {stages[n]}
        </span>
        {counter}
      </span>
    );
  }

  return (
    <ol className="flex flex-col gap-2 text-sm">
      {stages.map((s, k) => (
        <li
          key={s}
          className={`flex items-center gap-2 transition-colors ${
            k < n ? "text-ink/65" : k === n ? "font-semibold text-ink" : "text-ink/35"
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
          {k === searchAt && k <= n && counter}
        </li>
      ))}
    </ol>
  );
}
