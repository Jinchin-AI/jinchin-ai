// When an invoice row is "Бэлэн" (ready) and which codes the clerk can pick when it is not.
import type { Candidate, ClassifyResult, NatCode } from "./api";
import { FLAG_LABEL, flagDiff, flagsOf, type Flag } from "./border";
import { REVIEW_THRESHOLD } from "./hs";
import type { MemoryHit } from "./memory";
import type { LineInfo } from "./spreadsheet";

export type RowState = "ready" | "check" | "senior";
/** The same status words on every page and in the Excel file. */
export const STATE_LABEL: Record<RowState, string> = { ready: "Бэлэн", check: "Шалгах", senior: "Ахлахад илгээсэн" };
export type ReadyBy = "memory" | "similar" | "supplier" | "sure" | "clarified";

export type Row = {
  result: ClassifyResult;
  source: string;
  supplierHs?: string | null;
  memory?: MemoryHit | null;
  fromMemory?: boolean;
  readyBy?: ReadyBy | null;
  code: string;
  nat: string | null;
  state: RowState;
  edited: boolean;
  clarified?: { answer: string; prevCode: string };
  /** Quantity, unit and origin from the invoice row, when uploaded. */
  line?: LineInfo | null;
  /** Quantity in the declaration unit, typed by the clerk when the invoice counts in another unit. */
  declQty?: string;
};

export type Choice = { code: string; who: string };

const CYRILLIC = /[Ѐ-ӿ]/;

// Measured on the agent eval (README "Нарийвчлал"): MN holds ~96-98% at 0.8, EN drops below 0.9.
export const SURE_EN = 0.9;
export const SURE_MN = 0.8;

const fmt = (hs6: string) => (hs6.length === 6 ? `${hs6.slice(0, 4)}.${hs6.slice(4)}` : hs6);

export function natsFor(result: ClassifyResult, hs6: string): NatCode[] {
  const cand = result.candidates.find((c) => c.hs6 === hs6);
  return cand?.nat_codes ?? (hs6 === result.code ? result.nat_codes ?? [] : []);
}

export function searchTop(result: ClassifyResult): string | undefined {
  return result.search_top ?? result.candidates[0]?.hs6;
}

/** Add a code the search did not return (e.g. the supplier's) so the clerk can pick it. */
export function withCandidate(result: ClassifyResult, extra: Candidate | undefined): ClassifyResult {
  if (!extra || result.candidates.some((c) => c.hs6 === extra.hs6)) return result;
  return { ...result, candidates: [...result.candidates, { ...extra, rank: result.candidates.length + 1 }] };
}

function inCandidates(result: ClassifyResult, hs6: string | null | undefined): hs6 is string {
  return !!hs6 && result.candidates.some((c) => c.hs6 === hs6);
}

/** Border flags of a code: the picked 8-digit code, or all 8-digit codes under it. */
export function codeFlags(result: ClassifyResult, hs6: string, nat?: string | null): Flag[] {
  const nats = natsFor(result, hs6);
  const picked = nat ? nats.filter((n) => n.code === nat) : [];
  return flagsOf(picked.length ? picked : nats);
}

/** The search's top code when choosing it instead would change what the border asks for. */
export function borderRival(result: ClassifyResult, code: string, nat?: string | null): { code: string; flags: Flag[] } | null {
  const top = searchTop(result);
  if (!top || top === code || !inCandidates(result, top)) return null;
  const flags = flagDiff(codeFlags(result, code, nat), codeFlags(result, top));
  return flags.length ? { code: top, flags } : null;
}

/** Warnings that always stop automatic approval, whatever was approved before. */
function blocked(result: ClassifyResult, memory: MemoryHit | null, supplierHs: string | null): boolean {
  return (
    result.decided_by !== "agent" || // Gemini unavailable: only the search's guess
    result.needs_review ||
    !!result.clarifying_question?.trim() ||
    (result.confidence ?? 0) < REVIEW_THRESHOLD ||
    memoryConflict(memory, result.code) ||
    (!!supplierHs && supplierHs !== result.code) ||
    natsFor(result, result.code).length > 1
  );
}

/** Why the agent's own code can be trusted without the clerk, or null if it cannot. */
function readyReason(result: ClassifyResult, source: string, memory: MemoryHit | null, supplierHs: string | null, clarified: boolean): ReadyBy | null {
  if (blocked(result, memory, supplierHs)) return null;
  // Past a conflict check, so any past approval or supplier code here names the same code.
  if (clarified) return "clarified";
  if (memory && !memory.similar) return "memory";
  if (memory) return "similar";
  if (supplierHs) return "supplier";
  const conf = result.confidence ?? 0;
  const sure = CYRILLIC.test(source) ? SURE_MN : SURE_EN;
  // A code that changes the border paperwork versus the search's pick is worth one click.
  if (conf >= 0.9 || (conf >= sure && result.code === searchTop(result))) return borderRival(result, result.code) ? null : "sure";
  return null;
}

export function newRow(
  result: ClassifyResult,
  { source = result.description, memory = null, supplierHs = null, clarified = false, line = null }: {
    source?: string;
    memory?: MemoryHit | null;
    supplierHs?: string | null;
    clarified?: boolean;
    line?: LineInfo | null;
  } = {},
): Row {
  // The AI's code stays. A past approval is a recommendation: it can support that code, never override a warning.
  const nats = natsFor(result, result.code);
  const nat = nats.length === 1 ? nats[0].code : null;
  const readyBy = readyReason(result, source, memory, supplierHs, clarified);
  return {
    result,
    source,
    memory,
    supplierHs,
    line,
    edited: false,
    fromMemory: readyBy === "memory",
    readyBy,
    code: result.code,
    nat,
    state: readyBy ? "ready" : "check",
  };
}

/** The code has several 8-digit codes and the clerk has not picked one yet. */
export function needsNat(row: Row): boolean {
  return !row.nat && natsFor(row.result, row.code).length > 1;
}

/** A past approval of this exact item (or a similar one) names a different code. */
function memoryConflict(memory: MemoryHit | null | undefined, code: string): boolean {
  return !!memory && memory.code !== code;
}

/** Codes worth offering side by side on a yellow row: the agent's and any other source that disagrees. */
export function choices(row: Row): Choice[] {
  if (row.state !== "check" || row.edited) return [];
  const r = row.result;
  const list: Choice[] = [{ code: row.code, who: "AI" }];
  const add = (code: string | null | undefined, who: string) => {
    if (inCandidates(r, code) && !list.some((c) => c.code === code)) list.push({ code, who });
  };
  add(row.memory?.code, "Өмнө баталсан");
  add(row.supplierHs, "Нийлүүлэгч");
  add(searchTop(r), "Хайлт");
  return list.length > 1 ? list : [];
}

/** Why a row needs the clerk, in plain words. */
export function checkReason(row: Row): string {
  if (row.state !== "check") return "";
  if (!row.edited && !row.memory?.similar && memoryConflict(row.memory, row.code))
    return `Энэ барааг өмнө ${fmt(row.memory!.code)} гэж баталсан, AI одоо ${fmt(row.code)} гэж санал болгож байна. Аль нь зөвийг сонгоно уу.`;
  if (row.result.clarifying_question && !row.edited) return row.result.clarifying_question;
  if (needsNat(row)) return "Энэ ангилалд 8 оронтой хэд хэдэн дэд код байна. Тохирохыг нь сонгоно уу.";
  if (row.result.decided_by !== "agent") return "Кодыг нягталж баталгаажуулна уу.";
  const rival = row.edited ? null : borderRival(row.result, row.code, row.nat);
  if (rival)
    return `AI-ийн код болон хайлтын 1-р код (${fmt(rival.code)}) хил дээрх шаардлагаараа ялгаатай (${rival.flags
      .map((f) => FLAG_LABEL[f])
      .join(", ")}). Аль нь зөвийг сонгоно уу.`;
  if (choices(row).length > 1) return "Өөр өөр санал байна. Аль нь зөвийг сонгоно уу.";
  if (row.supplierHs && !inCandidates(row.result, row.supplierHs))
    return `Нийлүүлэгчийн код (${fmt(row.supplierHs)}) AI-ийн саналтай таарахгүй байна. Кодыг шалгана уу.`;
  return "Кодыг шалгаад таарч байвал «Зөв» дарна уу, эсвэл доороос өөр код сонгоно уу.";
}

export const READY_LABEL: Record<ReadyBy, string | null> = {
  memory: "Өмнө баталсан",
  similar: "Төстэй барааг өмнө баталсан",
  supplier: "Нийлүүлэгчийн кодтой таарсан",
  sure: null,
  clarified: null,
};
