// Types and calls for the FastAPI backend (backend/app.py, docs/API.md).
// The browser calls /api/*; next.config.ts proxies it to JINCHIN_API_URL.

export type Candidate = {
  rank: number;
  hs6: string;
  text: string;
  similarity: number;
};

export type ClassifyResult = {
  description: string;
  code: string;
  code_text: string;
  reason: string;
  gir_rule: string | null;
  confidence: number | null;
  needs_review: boolean;
  decided_by: string;
  candidates: Candidate[];
};

export type Health = {
  status: string;
  model?: string;
  method?: string;
  codes?: number;
};

export class ApiError extends Error {
  constructor(
    message: string,
    public kind: "offline" | "invalid" | "server",
  ) {
    super(message);
  }
}

async function post<T>(path: string, body: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch {
    throw new ApiError("Сервертэй холбогдож чадсангүй.", "offline");
  }
  if (res.ok) return res.json();
  // The proxy answers 500 with an HTML/text body when FastAPI is not running.
  const data = await res.json().catch(() => null);
  if (res.status === 422) {
    const detail = typeof data?.detail === "string" ? data.detail : "Тайлбараа шалгана уу.";
    throw new ApiError(detail, "invalid");
  }
  if (!data) throw new ApiError("Сервертэй холбогдож чадсангүй.", "offline");
  throw new ApiError("Серверт алдаа гарлаа. Хэсэг хүлээгээд дахин оролдоно уу.", "server");
}

export async function classify(text: string, k = 15): Promise<ClassifyResult> {
  const [result] = await classifyMany([text], k);
  return result;
}

/** One request for a whole invoice; the backend accepts up to MAX_LINES lines. */
export async function classifyMany(items: string[], k = 10): Promise<ClassifyResult[]> {
  const data = await post<{ results: ClassifyResult[] }>("/classify", { items, k });
  return data.results;
}

export const MAX_LINES = 200;

export async function health(): Promise<Health | null> {
  try {
    const res = await fetch("/api/health", { cache: "no-store" });
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}
