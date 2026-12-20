"use client";

import { useEffect, useState } from "react";
import { firstHealth, health, onServerReport, outdated, serverMode, SERVER_LABEL, type Health, type ServerMode } from "@/lib/health";

const DOT: Record<ServerMode, string> = {
  ready: "bg-brand",
  search: "bg-yellow-500",
  offline: "bg-red-600",
  checking: "border border-ink/50",
};

export function ServerStatus() {
  const [state, setState] = useState<Health | null | "checking">("checking");

  // Check once on load instead of polling every 30 s so serverless backends
  // (e.g. Modal) can scale to zero when idle. Users can click the pill to re-check, and the
  // effect below re-checks when a real request shows that the pill is out of date.
  useEffect(() => {
    let alive = true;
    firstHealth().then((h) => {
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

  const mode = serverMode(state);
  useEffect(
    () =>
      onServerReport((answered) => {
        if (outdated(mode, answered)) recheck();
      }),
    [mode],
  );

  const info = state !== "checking" && state?.codes != null ? `${state.codes.toLocaleString("en-US")} код` : "";
  const title = {
    ready: `${[info, state !== "checking" && state?.agent].filter(Boolean).join(" · ")}. Дарж холболтыг дахин шалгана`,
    search: "AI (Gemini) ажиллахгүй байна. Зөвхөн хайлтаар олдсон код гарах тул бүх кодыг шалгана уу. Дарж холболтыг дахин шалгана",
    offline: "Сервертэй холбогдож чадсангүй. Дарж холболтыг дахин шалгана",
    checking: "Холболтыг шалгаж байна",
  }[mode];

  return (
    <button
      type="button"
      onClick={recheck}
      disabled={mode === "checking"}
      title={title}
      className="relative inline-flex min-h-6 items-center gap-2 rounded-full border border-ink/20 px-2.5 py-1 text-xs whitespace-nowrap text-ink/75 transition-colors hover:bg-ink/5 focus-visible:outline-2 focus-visible:outline-brand disabled:cursor-wait"
    >
      <span aria-hidden className={`size-2 shrink-0 rounded-full ${DOT[mode]}`} />
      {/* Narrow phones show only the dot, so the header stays on one line; a problem keeps its text. */}
      <span role="status" className={mode === "ready" || mode === "checking" ? "max-[430px]:sr-only" : undefined}>
        {SERVER_LABEL[mode]}
      </span>
    </button>
  );
}
