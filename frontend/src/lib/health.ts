// What the header says about the backend (GET /health, backend/app.py).

export type Health = {
  status: string;
  model?: string;
  method?: string;
  /** The LLM's name; null when Gemini has no API key, so only the search works. */
  agent?: string | null;
  codes?: number;
};

export type ServerMode = "ready" | "search" | "offline" | "checking";

export const SERVER_LABEL: Record<ServerMode, string> = {
  ready: "Систем бэлэн",
  search: "Зөвхөн хайлтын горим",
  offline: "Холболт тасарсан",
  checking: "Холбогдож байна…",
};

/** null means the backend did not give a usable answer. */
export function serverMode(state: Health | null | "checking"): ServerMode {
  if (state === "checking") return "checking";
  if (state?.status !== "ok") return "offline";
  return state.agent ? "ready" : "search";
}

export async function health(): Promise<Health | null> {
  try {
    const res = await fetch("/api/health", { cache: "no-store" });
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}
