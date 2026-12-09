"use client";

import { useEffect, useState } from "react";
import { health, type Health } from "@/lib/api";

export function ServerStatus() {
  const [state, setState] = useState<Health | null | "checking">("checking");

  // Check once on load instead of polling every 30 s so serverless backends
  // (e.g. Modal) can scale to zero when idle. Users can click the pill to re-check.
  useEffect(() => {
    let alive = true;
    health().then((h) => {
      if (alive) setState(h);
    });
    return () => {
      alive = false;
    };
  }, []);

  function recheck() {
    setState("checking");
    health().then((h) => setState(h));
  }

  const ready = state !== "checking" && state?.status === "ok";
  const label = state === "checking" ? "Сервер шалгаж байна…" : ready ? "Сервер бэлэн" : "Сервер холбогдоогүй";

  return (
    <button
      type="button"
      onClick={recheck}
      disabled={state === "checking"}
      title="Серверийн төлөвийг дахин шалгах"
      className="inline-flex items-center gap-2 rounded-full border border-ink/20 px-2.5 py-1 text-xs whitespace-nowrap text-ink/75 transition-colors hover:bg-ink/5 focus-visible:outline-2 focus-visible:outline-brand disabled:cursor-wait"
    >
      <span
        aria-hidden
        className={`size-1.5 rounded-full ${state === "checking" ? "bg-ink/30" : ready ? "bg-brand" : "bg-warn"}`}
      />
      <span role="status">{label}</span>
      {ready && state.codes != null && (
        <span className="hidden sm:inline">
          · {state.codes.toLocaleString("en-US")} код{state.agent ? " · GIR агент" : ""}
        </span>
      )}
    </button>
  );
}
