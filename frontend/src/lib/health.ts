// What the header says about the backend (GET /health, backend/app.py).

export type Health = {
  status: string;
  model?: string;
  method?: string;
  /** The LLM's name; null when Gemini has no API key, so only the search works. */
  agent?: string | null;
  codes?: number;
  /** Missing from backends before 2026-12-11. */
  prompt_version?: string;
};

export type ServerMode = "ready" | "search" | "offline" | "checking";

export const SERVER_LABEL: Record<ServerMode, string> = {
  ready: "Систем бэлэн",
  search: "Зөвхөн хайлтын горим",
  offline: "Холболт тасарсан",
  checking: "Холбогдож байна…",
};

const reports = new EventTarget();

/** Called after a real request: did the backend answer it? */
export function reportServer(answered: boolean) {
  reports.dispatchEvent(new CustomEvent("report", { detail: answered }));
}

/** Calls `listener` after every report. Returns the function that stops it. */
export function onServerReport(listener: (answered: boolean) => void): () => void {
  const handle = (e: Event) => listener((e as CustomEvent<boolean>).detail);
  reports.addEventListener("report", handle);
  return () => reports.removeEventListener("report", handle);
}

/** True when a real request shows the opposite of what the header says, so it must check again. */
export function outdated(mode: ServerMode, answered: boolean): boolean {
  return mode !== "checking" && (mode === "offline") === answered;
}

/** null means the backend did not give a usable answer. */
export function serverMode(state: Health | null | "checking"): ServerMode {
  if (state === "checking") return "checking";
  if (state?.status !== "ok") return "offline";
  return state.agent ? "ready" : "search";
}

let first: Promise<Health | null> | null = null;

/** The first check on this page, shared so that the backend is asked once. */
export function firstHealth(): Promise<Health | null> {
  return (first ??= health());
}

export async function health(): Promise<Health | null> {
  try {
    const res = await fetch("/api/health", { cache: "no-store" });
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}
