"use client";

import { useEffect, useState } from "react";
import { health, type Health } from "@/lib/api";

const POLL_MS = 30_000;

export function ServerStatus() {
  const [state, setState] = useState<Health | null | "checking">("checking");

  // Re-check every 30 s so the pill notices when the backend stops or comes back.
  useEffect(() => {
    let alive = true;
    const check = () => health().then((h) => alive && setState(h));
    check();
    const id = setInterval(check, POLL_MS);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, []);

  const ready = state !== "checking" && state?.status === "ok";
  const label = state === "checking" ? "Сервер шалгаж байна…" : ready ? "Сервер бэлэн" : "Сервер холбогдоогүй";

  return (
    <span
      role="status"
      className="inline-flex items-center gap-2 rounded-full border border-ink/20 px-2.5 py-1 text-xs whitespace-nowrap text-ink/75"
    >
      <span
        aria-hidden
        className={`size-1.5 rounded-full ${state === "checking" ? "bg-ink/30" : ready ? "bg-brand" : "bg-warn"}`}
      />
      {label}
      {ready && state.codes != null && (
        <span className="hidden sm:inline">· {state.codes.toLocaleString("en-US")} код</span>
      )}
    </span>
  );
}
