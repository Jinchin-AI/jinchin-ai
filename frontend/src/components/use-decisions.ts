"use client";

import { useCallback, useEffect, useState } from "react";
import { listDecisions, type Decision, type DecisionStatus } from "@/lib/decisions";

export type DecisionsState =
  | { status: "loading" }
  | { status: "done"; rows: Decision[] }
  | { status: "error"; message: string };

/** Loads decisions from Supabase; `reload` re-fetches, `setRows` patches locally after an update. */
export function useDecisions(filter?: DecisionStatus) {
  const [state, setState] = useState<DecisionsState>({ status: "loading" });

  const reload = useCallback(async () => {
    setState({ status: "loading" });
    try {
      setState({ status: "done", rows: await listDecisions(filter) });
    } catch (e) {
      setState({ status: "error", message: e instanceof Error ? e.message : String(e) });
    }
  }, [filter]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on mount
    reload();
  }, [reload]);

  const setRows = useCallback((fn: (rows: Decision[]) => Decision[]) => {
    setState((s) => (s.status === "done" ? { status: "done", rows: fn(s.rows) } : s));
  }, []);

  return { state, reload, setRows };
}

export function formatDate(iso: string): string {
  return new Intl.DateTimeFormat("mn-MN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(iso));
}
