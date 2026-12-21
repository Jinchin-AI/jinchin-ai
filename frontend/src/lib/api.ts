// Types and calls for the FastAPI backend (backend/app.py, docs/API.md).
// The browser calls /api/*; next.config.ts proxies it to JINCHIN_API_URL.
import { reportServer } from "./health";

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
  /** The agent's choice between several 8-digit codes, and the words of the line it rests on. Missing when the line does not decide it. */
  nat_code?: string | null;
  nat_basis?: string | null;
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

/**
 * offline: no connection, or the backend did not answer (502, 503, 504). invalid: the request itself must
 * change (413, 422). busy: request limit (429). config: the site is set up wrongly, so retrying cannot help.
 * server: everything else, including a reply the site cannot use.
 */
export type ApiErrorKind = "offline" | "invalid" | "server" | "busy" | "config";

const HTTP_ERRORS: Record<number, { kind: ApiErrorKind; message: string }> = {
  401: { kind: "config", message: "Системийн тохиргоо буруу байна." },
  413: { kind: "invalid", message: "Илгээсэн мэдээллийн хэмжээ хэтэрсэн байна." },
  422: { kind: "invalid", message: "Барааны нэр, тайлбараа шалгана уу." },
  429: { kind: "busy", message: "Хэт олон удаа хандсан байна. Түр хүлээнэ үү." },
  500: { kind: "server", message: "Серверт алдаа гарлаа." },
  502: { kind: "offline", message: "Сервертэй холбогдож чадсангүй." },
  503: { kind: "offline", message: "Үйлчилгээ түр ажиллахгүй байна." },
  504: { kind: "offline", message: "Сервер хугацаандаа хариу өгсөнгүй." },
};

export class ApiError extends Error {
  kind: ApiErrorKind;
  status?: number;
  /** Seconds to wait before trying again, when the server said so (Retry-After). */
  retryAfter?: number;

  // Plain fields, not constructor shorthand, so Node can run this file in npm test.
  constructor(message: string, kind: ApiErrorKind, status?: number, retryAfter?: number) {
    super(message);
    this.kind = kind;
    this.status = status;
    this.retryAfter = retryAfter;
  }
}

/** What to show for any error from this file. Unexpected ones are in English, so they get a general message. */
export function errorText(e: unknown): string {
  return e instanceof ApiError ? e.message : "Алдаа гарлаа. Дахин оролдоно уу.";
}

/** False when sending the same request again cannot help. */
export function canRetry(e: unknown): boolean {
  return !(e instanceof ApiError) || (e.kind !== "invalid" && e.kind !== "config");
}

/** Seconds from a Retry-After header, which is either a number of seconds or a date. */
export function retryAfterSeconds(header: string | null): number | undefined {
  const value = header?.trim();
  if (!value) return undefined;
  const seconds = /^\d+$/.test(value) ? Number(value) : Math.ceil((Date.parse(value) - Date.now()) / 1000);
  return seconds > 0 ? seconds : undefined;
}

function httpError(res: Response): ApiError {
  // Our own proxy: the session ended (signed out, role changed). The draft is kept, so go to the login page.
  if (res.status === 401 && res.headers.get("x-jinchin-signin")) {
    if (typeof window !== "undefined") {
      // A full load on purpose: outside React, and it drops the old session's state.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.assign(`/login?next=${encodeURIComponent(window.location.pathname)}`);
    }
    return new ApiError("Нэвтрэх хугацаа дууссан. Дахин нэвтэрнэ үү.", "config", 401);
  }
  const { kind, message } = HTTP_ERRORS[res.status] ?? HTTP_ERRORS[500];
  const after = retryAfterSeconds(res.headers.get("retry-after"));
  const when = after === undefined ? "" : after < 60 ? `${after} секундийн` : `${Math.ceil(after / 60)} минутын`;
  return new ApiError(when ? `${message} ${when} дараа дахин оролдоно уу.` : message, kind, res.status, after);
}

const malformed = () => new ApiError("Серверээс буруу хариу ирлээ. Дахин оролдоно уу.", "server");
const incomplete = () => new ApiError("Серверээс дутуу хариу ирлээ. Дахин оролдоно уу.", "server");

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

/** The JSON object the backend replied with. Its fields are not checked yet: each caller checks what it needs. */
async function post(path: string, body: unknown, signal?: AbortSignal): Promise<Record<string, unknown>> {
  let res: Response;
  let text: string;
  try {
    res = await fetch(`/api${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal,
    });
    text = res.ok ? await res.text() : ""; // the connection can also drop while the reply is read
  } catch (e) {
    signal?.throwIfAborted();
    if (e instanceof DOMException && e.name === "AbortError") throw e;
    reportServer(false);
    throw new ApiError("Сервертэй холбогдож чадсангүй. Интернэт холболтоо шалгана уу.", "offline");
  }
  if (!res.ok) {
    const error = httpError(res);
    if (error.kind === "offline") reportServer(false);
    throw error;
  }
  reportServer(true);
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw malformed();
  }
  if (!isObject(data)) throw malformed();
  return data;
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function isCandidate(v: unknown): v is Candidate {
  return isObject(v) && typeof v.hs6 === "string" && (v.nat_codes == null || Array.isArray(v.nat_codes));
}

/** The fields the pages cannot work without. */
function isResult(v: unknown): v is ClassifyResult {
  return (
    isObject(v) &&
    typeof v.description === "string" &&
    typeof v.code === "string" &&
    /^\d{6}$/.test(v.code) &&
    (v.nat_codes == null || Array.isArray(v.nat_codes)) &&
    Array.isArray(v.candidates) &&
    v.candidates.every(isCandidate)
  );
}

export async function classify(text: string, k = 15): Promise<ClassifyResult> {
  const [result] = await classifyMany([text], k);
  return result;
}

/** One request for a batch of lines; the backend accepts up to 200 lines per call. */
export async function classifyMany(items: string[], k = 15, signal?: AbortSignal): Promise<ClassifyResult[]> {
  const { results } = await post("/classify", { items, k }, signal);
  // Results are matched to products by position, so a wrong count would put codes on the wrong products.
  if (!Array.isArray(results) || results.length !== items.length || results.some((r) => r == null)) throw incomplete();
  return classifyResults(results);
}

/** Checks the results of one reply and tidies their 8-digit codes. */
export function classifyResults(results: unknown[]): ClassifyResult[] {
  if (!results.every(isResult)) throw malformed();
  return results.map(cleanResult);
}

const MAX_CODES = 200; // backend /codes accepts 200 codes per request

/** Text and 8-digit codes for given 6-digit codes, e.g. the supplier's own. */
export async function codeInfo(codes: string[], options: WaitOptions = {}): Promise<Candidate[]> {
  const out: Candidate[] = [];
  for (let i = 0; i < codes.length; i += MAX_CODES) {
    const part = codes.slice(i, i + MAX_CODES);
    const { results } = await waitWhenBusy(() => post("/codes", { codes: part }, options.signal), options);
    // Codes the tariff does not have are left out of the reply, so it may be shorter than the request.
    if (!Array.isArray(results)) throw incomplete();
    if (!results.every(isCandidate)) throw malformed();
    out.push(...results.map(cleanCandidate));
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
    const { rows } = await post("/extract", { text });
    if (!Array.isArray(rows)) throw incomplete();
    const str = (v: unknown) => (typeof v === "string" ? v : "");
    return rows.map((r: unknown) => {
      if (!isObject(r) || typeof r.description !== "string") throw malformed();
      return { description: r.description, material: str(r.material), hs_code: str(r.hs_code) };
    });
  } catch (e) {
    if (e instanceof ApiError && e.status === 404)
      // The backend is older than this site: retrying will not help.
      throw new ApiError("PDF, зураг унших үйлчилгээ одоогоор ажиллахгүй байна. Excel эсвэл CSV файл оруулна уу.", "config", 404);
    throw e;
  }
}

export type SupplierLang = "en" | "zh";
export type OpenQuestion = { product: string; question: string; answers: string[] };
const MAX_QUESTIONS = 50; // backend /supplier-questions accepts 50 per request

/** The clerk's open questions in the supplier's language, in the same order. */
export async function supplierQuestions(items: OpenQuestion[], lang: SupplierLang): Promise<string[]> {
  const out: string[] = [];
  for (let i = 0; i < items.length; i += MAX_QUESTIONS) {
    const part = items.slice(i, i + MAX_QUESTIONS);
    const { questions } = await post("/supplier-questions", { items: part, lang });
    if (!Array.isArray(questions) || questions.length !== part.length) throw incomplete();
    if (!questions.every((q) => typeof q === "string")) throw malformed();
    out.push(...questions);
  }
  return out;
}

export type SentQuestion = OpenQuestion & { n: number; line: number };
/** `quote`: the supplier's own words the answer rests on. */
export type SupplierAnswer = { n: number; answer: string; quote: string };

/** What the supplier's reply says about each question. Questions it does not answer are left out. */
export async function supplierReply(items: SentQuestion[], reply: string): Promise<SupplierAnswer[]> {
  const out: SupplierAnswer[] = [];
  try {
    for (let i = 0; i < items.length; i += MAX_QUESTIONS) {
      const { answers } = await post("/supplier-reply", { items: items.slice(i, i + MAX_QUESTIONS), reply });
      if (!Array.isArray(answers)) throw incomplete();
      for (const a of answers as unknown[]) {
        if (!isObject(a) || typeof a.n !== "number" || typeof a.answer !== "string" || typeof a.quote !== "string") throw malformed();
        out.push({ n: a.n, answer: a.answer, quote: a.quote });
      }
    }
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) throw new ApiError("Хариу унших үйлчилгээ одоогоор ажиллахгүй байна. Асуултад өөрөө хариулна уу.", "config", 404);
    throw e;
  }
  return out;
}

/** The 6-digit codes the search finds closest to each line, best first. */
export async function closestCodes(items: string[], signal?: AbortSignal): Promise<string[][]> {
  const { results } = await post("/search", { items, k: 15 }, signal);
  if (!Array.isArray(results)) throw incomplete();
  return results.map((r: unknown) => (isObject(r) && Array.isArray(r.candidates) ? r.candidates.filter(isCandidate).map((c) => c.hs6) : []));
}

export const MAX_LINES = 1000;
