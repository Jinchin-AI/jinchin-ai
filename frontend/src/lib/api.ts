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

export type ApiErrorKind = "offline" | "invalid" | "server" | "busy";

export class ApiError extends Error {
  kind: ApiErrorKind;
  status?: number;
  /** Seconds to wait before trying again, for "busy" (HTTP 429). */
  retryAfter?: number;

  // Plain fields, not constructor shorthand, so Node can run this file in npm test.
  constructor(message: string, kind: ApiErrorKind, status?: number, retryAfter?: number) {
    super(message);
    this.kind = kind;
    this.status = status;
    this.retryAfter = retryAfter;
  }
}

const DEFAULT_WAIT = 60; // seconds, when a 429 does not say how long
const MAX_WAIT = 120; // a longer limit (the backend's hourly one) is reported instead of waited out
const MAX_WAITS = 3; // in a row, for one request

/** Rejects as soon as `signal` aborts, even if `work` itself cannot be cancelled. */
export function untilAborted<T>(work: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return work;
  return new Promise<T>((resolve, reject) => {
    const stop = () => reject(signal.reason);
    if (signal.aborted) stop();
    else signal.addEventListener("abort", stop, { once: true });
    work.then(resolve, reject).finally(() => signal.removeEventListener("abort", stop));
  });
}

export type WaitOptions = {
  signal?: AbortSignal;
  /** Called with the time (ms) the request will be sent again, then with null when it is. */
  onWait?: (until: number | null) => void;
};

/** Run `request`; on HTTP 429 wait as long as the server asks, then send the same request again. */
async function waitWhenBusy<T>(request: () => Promise<T>, { signal, onWait }: WaitOptions): Promise<T> {
  for (let waits = 0; ; waits++) {
    signal?.throwIfAborted();
    try {
      return await request();
    } catch (e) {
      if (!(e instanceof ApiError) || e.kind !== "busy" || waits >= MAX_WAITS) throw e;
      const ms = (e.retryAfter ?? DEFAULT_WAIT) * 1000;
      if (ms > MAX_WAIT * 1000) throw e;
      onWait?.(Date.now() + ms);
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        await untilAborted(new Promise<void>((r) => (timer = setTimeout(r, ms))), signal);
      } finally {
        clearTimeout(timer);
        onWait?.(null);
      }
    }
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
    const after = Number(res.headers.get("retry-after") || NaN);
    throw new ApiError(detail, "busy", 429, after > 0 ? after : undefined);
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
  // Results are matched to products by position, so a short reply would put codes on the wrong products.
  if (data.results?.length !== items.length) throw new ApiError("Серверээс дутуу хариу ирлээ. Дахин оролдоно уу.", "server");
  return data.results.map(cleanResult);
}

const MAX_CODES = 200; // backend /codes accepts 200 codes per request

/** Text and 8-digit codes for given 6-digit codes, e.g. the supplier's own. */
export async function codeInfo(codes: string[], options: WaitOptions = {}): Promise<Candidate[]> {
  const out: Candidate[] = [];
  for (let i = 0; i < codes.length; i += MAX_CODES) {
    const part = codes.slice(i, i + MAX_CODES);
    const data = await waitWhenBusy(() => post<{ results: Candidate[] }>("/codes", { codes: part }, options.signal), options);
    out.push(...data.results.map(cleanCandidate));
  }
  return out;
}

/**
 * Send a whole invoice/inventory in chunks so large batches show live progress, support cancellation,
 * and stay well under the backend's 200-line per-request limit. Chunks go one after another, and a
 * chunk is only sent again when the server refused it (HTTP 429), so no product is classified twice.
 */
export async function classifyChunked(
  items: string[],
  options: WaitOptions & {
    k?: number;
    chunkSize?: number;
    onProgress?: (done: number, total: number, partial: ClassifyResult[]) => void;
  } = {},
): Promise<ClassifyResult[]> {
  const { k = 15, chunkSize = 25, signal, onProgress } = options;
  const out: ClassifyResult[] = [];
  for (let i = 0; i < items.length; i += chunkSize) {
    const slice = items.slice(i, i + chunkSize);
    out.push(...(await waitWhenBusy(() => classifyMany(slice, k, signal), options)));
    onProgress?.(out.length, items.length, [...out]);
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
