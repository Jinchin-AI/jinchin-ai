// Types and calls for the FastAPI backend (backend/app.py, docs/API.md).
// The browser calls /api/*; next.config.ts proxies it to JINCHIN_API_URL.

export type NatCode = {
  code: string;
  mn: string;
  en: string;
  tax_types: string[];
  pref_countries: string[];
  lab_required: boolean;
  gs_required: boolean;
  gs_license: boolean;
  measure: string | null;
  gaali_id: string | null;
  /** gaali.mn group heading above this code (a 7-digit line), already prefixed to `mn`. */
  group?: string | null;
};

/**
 * 8-digit codes only. gaali.mn also lists 7-digit group headers (e.g. 2106901 above 21069011):
 * they cannot be declared, so they become a label on their children. No-op on new backends.
 */
export function nationalCodes(nats: NatCode[] | undefined): NatCode[] | undefined {
  if (!nats || !nats.some((n) => n.code.length !== 8)) return nats;
  const groups = new Map(nats.filter((n) => n.code.length === 7).map((n) => [n.code, n.mn]));
  return nats
    .filter((n) => n.code.length === 8)
    .map((n) => {
      const g = groups.get(n.code.slice(0, 7));
      return g ? { ...n, group: g, mn: `${g} › ${n.mn}` } : n;
    });
}

function cleanCandidate<T extends { nat_codes?: NatCode[] }>(c: T): T {
  return c.nat_codes ? { ...c, nat_codes: nationalCodes(c.nat_codes) } : c;
}

function cleanResult(r: ClassifyResult): ClassifyResult {
  return { ...cleanCandidate(r), candidates: r.candidates.map(cleanCandidate) };
}

export type Candidate = {
  rank: number;
  hs6: string;
  text: string;
  text_mn?: string;
  nat_codes?: NatCode[];
  similarity: number;
};

export type AgentStep = string | { tool: string; summary: string };

export type ClassifyResult = {
  description: string;
  code: string;
  code_text: string;
  code_text_mn?: string;
  nat_codes?: NatCode[];
  reason: string;
  gir_rule: string | null;
  confidence: number | null;
  needs_review: boolean;
  decided_by: string;
  /** The search's own first pick before the agent decided. */
  search_top?: string | null;
  candidates: Candidate[];
  clarifying_question?: string | null;
  quick_replies?: string[];
  steps?: AgentStep[];
  /** Chapter-note excerpts the agent was actually given, so the broker can check what the reason cites. */
  notes_used?: { chapter: string; excerpt: string }[];
  /** The LLM's own estimate; `confidence` is this capped by the signals below. */
  llm_confidence?: number | null;
  confidence_signals?: Record<string, unknown>;
  /** Audit: which LLM, prompt and tariff produced this result. Missing from older backends. */
  model?: string | null;
  prompt_version?: string | null;
  tariff_edition?: string | null;
};

export type Health = {
  status: string;
  model?: string;
  method?: string;
  agent?: string | null;
  codes?: number;
};

export class ApiError extends Error {
  constructor(
    message: string,
    public kind: "offline" | "invalid" | "server" | "busy",
    public status?: number,
  ) {
    super(message);
  }
}

async function post<T>(path: string, body: unknown, signal?: AbortSignal): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal,
    });
  } catch (e) {
    if (e instanceof DOMException && e.name === "AbortError") throw e;
    throw new ApiError("Сервертэй холбогдож чадсангүй.", "offline");
  }
  if (res.ok) return res.json();
  // The proxy answers 500 with an HTML/text body when FastAPI is not running.
  const data = await res.json().catch(() => null);
  if (res.status === 422) {
    const detail = typeof data?.detail === "string" ? data.detail : "Тайлбараа шалгана уу.";
    throw new ApiError(detail, "invalid");
  }
  if (res.status === 429) {
    const detail = typeof data?.detail === "string" ? data.detail : "Хэт олон хүсэлт ирлээ. Түр хүлээгээд дахин оролдоно уу.";
    throw new ApiError(detail, "busy");
  }
  if (!data) throw new ApiError("Сервертэй холбогдож чадсангүй.", "offline");
  throw new ApiError("Серверт алдаа гарлаа. Хэсэг хүлээгээд дахин оролдоно уу.", "server", res.status);
}

export async function classify(text: string, k = 15): Promise<ClassifyResult> {
  const [result] = await classifyMany([text], k);
  return result;
}

/** One request for a batch of lines; the backend accepts up to 200 lines per call. */
export async function classifyMany(items: string[], k = 15, signal?: AbortSignal): Promise<ClassifyResult[]> {
  const data = await post<{ results: ClassifyResult[] }>("/classify", { items, k }, signal);
  return data.results.map(cleanResult);
}

/** Text and 8-digit codes for given 6-digit codes, e.g. the supplier's own. */
export async function codeInfo(codes: string[]): Promise<Candidate[]> {
  if (codes.length === 0) return [];
  const data = await post<{ results: Candidate[] }>("/codes", { codes });
  return data.results.map(cleanCandidate);
}

/**
 * Send a whole invoice/inventory in chunks so large batches show live progress,
 * support cancellation, and stay well under the backend's 200-line per-request limit.
 */
export async function classifyChunked(
  items: string[],
  options: {
    k?: number;
    chunkSize?: number;
    signal?: AbortSignal;
    onProgress?: (done: number, total: number, partial: ClassifyResult[]) => void;
  } = {},
): Promise<ClassifyResult[]> {
  const { k = 15, chunkSize = 25, signal, onProgress } = options;
  if (items.length <= chunkSize) {
    const res = await classifyMany(items, k, signal);
    onProgress?.(res.length, items.length, res);
    return res;
  }
  const out: ClassifyResult[] = [];
  for (let i = 0; i < items.length; i += chunkSize) {
    if (signal?.aborted) break;
    const slice = items.slice(i, i + chunkSize);
    const part = await classifyMany(slice, k, signal);
    out.push(...part);
    onProgress?.(out.length, items.length, out);
  }
  return out;
}

export type ExtractedRow = { description: string; material: string; hs_code: string };

/** Invoice line items from masked invoice text (backend /extract, Gemini). Only masked text is sent. */
export async function extractRows(text: string): Promise<ExtractedRow[]> {
  try {
    const data = await post<{ rows: ExtractedRow[] }>("/extract", { text });
    return data.rows;
  } catch (e) {
    if (e instanceof ApiError && e.status === 404)
      // The backend is older than this site: retrying will not help.
      throw new ApiError("PDF, зураг унших үйлчилгээ одоогоор ажиллахгүй байна. Excel эсвэл CSV файл оруулна уу.", "server", 404);
    throw e;
  }
}

export const MAX_LINES = 1000;

export async function health(): Promise<Health | null> {
  try {
    const res = await fetch("/api/health", { cache: "no-store" });
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}
