// When an invoice row is "Бэлэн" (ready) and which codes the clerk can pick when it is not.
import type { Candidate, ClassifyResult, NatCode } from "./api";
import type { ClarifyStep } from "./clarify";
import { FLAG_LABEL, flagDiff, flagsOf, requiredUnit, unitStatus, type Flag } from "./border";
import { narrowNats, natFromDetails } from "./details";
import { isNatOf, REVIEW_THRESHOLD } from "./hs";
import type { EscalateReason } from "./review-reasons";
import type { MemoryHit } from "./memory";
import type { RowPack } from "./packing";
import type { LineInfo } from "./spreadsheet";

export type RowState = "ready" | "check" | "senior";
/** The same status words on every page and in the Excel file. */
export const STATE_LABEL: Record<RowState, string> = { ready: "Бэлэн", check: "Шалгах", senior: "Ахлах хянана" };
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
  /** What in the line decided between several 8-digit codes: "2022 он, 2.8 л". Null when the clerk picked it or there was one. */
  natBy?: string | null;
  state: RowState;
  /** Ready as soon as it was classified, without the clerk. */
  auto: boolean;
  edited: boolean;
  /** Why a declarant hands it to a senior. */
  why?: EscalateReason;
  /** The AI's questions the clerk answered, oldest first. */
  clarified?: ClarifyStep[];
  /** Quantity, unit and origin from the invoice row, when uploaded. */
  line?: LineInfo | null;
  /** Quantity in the declaration unit, typed by the clerk when the invoice counts in another unit. */
  declQty?: string;
  /** Typed by the clerk for the cost estimate. Like `line`, these stay in the browser. */
  value?: string;
  /** The clerk does not know the answer, so the question goes to the supplier. */
  asked?: boolean;
  /** "" when the clerk says the country is unknown. */
  origin?: string;
  /** What the packing list says about it: null when the list does not have it, undefined without a list. */
  pack?: RowPack | null;
};

export type Choice = { code: string; who: string };

const CYRILLIC = /[Ѐ-ӿ]/;

// Measured on the agent eval (README "Нарийвчлал"): MN holds ~96-98% at 0.8, EN drops below 0.9.
export const SURE_EN = 0.9;
export const SURE_MN = 0.8;

const fmt = (hs6: string) => (hs6.length === 6 ? `${hs6.slice(0, 4)}.${hs6.slice(4)}` : hs6);

/** The 8-digit codes that can be declared under a 6-digit code. Anything else the server sends is left out. */
export function natsFor(result: ClassifyResult, hs6: string): NatCode[] {
  const cand = result.candidates.find((c) => c.hs6 === hs6);
  const list = cand?.nat_codes ?? (hs6 === result.code ? result.nat_codes ?? [] : []);
  return list.filter((n) => isNatOf(n.code, hs6));
}

/** The 8-digit code to use: the picked one if it belongs to this 6-digit code, or the only one there is. */
export function natOf(result: ClassifyResult, hs6: string, picked?: string | null): string | null {
  const nats = natsFor(result, hs6);
  if (nats.length === 1) return nats[0].code;
  return nats.find((n) => n.code === picked)?.code ?? null;
}

/** The 8-digit code the line itself decides, when there are several: by its numbers, else by the agent's reading of its words. */
export function natFromLine(result: ClassifyResult, hs6: string): { code: string; by: string } | null {
  const nats = natsFor(result, hs6);
  if (nats.length < 2) return null;
  const exact = natFromDetails(result.description, nats);
  if (exact) return { code: exact.code, by: exact.facts.join(", ") };
  const { nat_code: code, nat_basis: basis } = result;
  if (hs6 !== result.code || !code || !basis) return null;
  // Never against a number in the line.
  return narrowNats(result.description, nats).fits.some((n) => n.code === code) ? { code, by: basis } : null;
}

/** A short official name: the 8-digit code's, with its heading when that is as brief as "Бусад". */
export function codeName(row: Row): string {
  const cand = row.result.candidates.find((c) => c.hs6 === row.code);
  const path = (cand?.text_mn || cand?.text || row.result.code_text).split(" > ");
  const heading = (path[1] ?? "").replace(/\.$/, "");
  const leaf = natsFor(row.result, row.code).find((n) => n.code === row.nat)?.mn || path[path.length - 1];
  return heading && leaf.length < 40 ? `${leaf} · ${heading}` : leaf;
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

/** Warnings that always stop automatic approval, whatever was approved before. `nat`: the 8-digit code, if it is settled. */
function blocked(result: ClassifyResult, nat: string | null, memory: MemoryHit | null, supplierHs: string | null): boolean {
  return (
    result.decided_by !== "agent" || // Gemini unavailable: only the search's guess
    result.needs_review ||
    !!result.clarifying_question?.trim() ||
    (result.confidence ?? 0) < REVIEW_THRESHOLD ||
    memoryConflict(memory, result.code) ||
    (!!supplierHs && supplierHs !== result.code) ||
    !nat // none, or several to pick from
  );
}

/** Why the agent's own code can be trusted without the clerk, or null if it cannot. */
function readyReason(
  result: ClassifyResult,
  nat: string | null,
  source: string,
  memory: MemoryHit | null,
  supplierHs: string | null,
  clarified: boolean,
): ReadyBy | null {
  if (blocked(result, nat, memory, supplierHs)) return null;
  // Past a conflict check, so any past approval or supplier code here names the same code.
  if (clarified) return "clarified";
  if (memory && !memory.similar) return "memory";
  if (memory) return "similar";
  if (supplierHs) return "supplier";
  const conf = result.confidence ?? 0;
  const sure = CYRILLIC.test(source) ? SURE_MN : SURE_EN;
  // A code that changes the border paperwork versus the search's pick is worth one click.
  if (conf >= 0.9 || (conf >= sure && result.code === searchTop(result))) return borderRival(result, result.code, nat) ? null : "sure";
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
  const chosen = natFromLine(result, result.code);
  const nat = natOf(result, result.code, chosen?.code);
  const readyBy = readyReason(result, nat, source, memory, supplierHs, clarified);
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
    natBy: chosen?.by ?? null,
    state: readyBy ? "ready" : "check",
    auto: !!readyBy,
  };
}

/** No 8-digit code yet: the clerk has not picked one of several, or the code has none. Such a row is never ready. */
export function needsNat(row: Row): boolean {
  return !natOf(row.result, row.code, row.nat);
}

/** The clerk accepts the current code. */
export function confirmRow(row: Row): Row {
  return needsNat(row) ? row : { ...row, nat: natOf(row.result, row.code, row.nat), state: "ready" };
}

/** The clerk picks an 8-digit code. One that is not under the row's 6-digit code is ignored. */
export function pickNat(row: Row, nat: string): Row {
  if (!natsFor(row.result, row.code).some((n) => n.code === nat)) return row;
  return { ...row, nat, natBy: null, state: row.state === "senior" ? "senior" : "ready" };
}

/** The clerk picks another 6-digit code. The old 8-digit code never carries over. */
export function pickCode(row: Row, hs6: string): Row {
  const chosen = natFromLine(row.result, hs6);
  const nat = natOf(row.result, hs6, chosen?.code);
  return { ...row, code: hs6, nat, natBy: chosen?.by ?? null, edited: true, state: nat ? "ready" : "check" };
}

/** The clerk types a code; `cand` is what the tariff says about it. Typing the current code accepts it. */
export function pickTyped(row: Row, cand: Candidate, nat: string | null): Row {
  const next = cand.hs6 === row.code ? confirmRow(row) : pickCode({ ...row, result: withCandidate(row.result, cand) }, cand.hs6);
  return nat ? pickNat(next, nat) : next;
}

/** A past approval of this exact item (or a similar one) names a different code. */
function memoryConflict(memory: MemoryHit | null | undefined, code: string): boolean {
  return !!memory && memory.code !== code;
}

/**
 * Quantity to declare: the clerk's figure, the invoice's when it already counts in the declaration unit, or the net
 * weight for goods declared in kg. `byWeight`: taken from the net weight.
 */
export function declQuantity(row: Row): { unit: string | null; qty: string; needsInput: boolean; byWeight?: boolean } {
  const nats = natsFor(row.result, row.code);
  const picked = row.nat ? nats.filter((n) => n.code === row.nat) : nats;
  const unit = requiredUnit(picked.length ? picked : nats);
  const status = unitStatus(unit, row.line?.unit);
  if (row.declQty) return { unit, qty: row.declQty, needsInput: false };
  if (status === "ok") return { unit, qty: row.line?.qty ?? "", needsInput: false };
  const net = row.pack?.net ?? row.line?.net ?? null;
  if (unit === "KG" && net != null) return { unit, qty: String(net), needsInput: false, byWeight: true };
  return { unit, qty: "", needsInput: status === "convert" && !!row.line?.qty };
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

export const PICK_NAT = "Энэ 6 оронтой кодод 8 оронтой хэд хэдэн код багтана. Тохирохыг нь сонгоно уу.";

/** What to look up before picking an 8-digit code, when the codes differ by a number. */
export function pickNatReason(result: ClassifyResult, hs6: string): string {
  const { missing } = narrowNats(result.description, natsFor(result, hs6));
  const list = missing.length > 1 ? `${missing.slice(0, -1).join(", ")} болон ${missing.at(-1)}` : missing[0];
  return list ? `8 оронтой код нь дараах мэдээллээс хамаарна: ${list}. Тохирохыг нь сонгоно уу.` : PICK_NAT;
}
export const NO_NAT = "Энэ 6 оронтой кодод багтах 8 оронтой код олдсонгүй. Өөр код сонгох эсвэл ахлахаар хянуулна уу.";

/** Why a row needs the clerk, in plain words. */
export function checkReason(row: Row): string {
  if (row.state !== "check") return "";
  if (!row.edited && !row.memory?.similar && memoryConflict(row.memory, row.code))
    return `Энэ бараанд өмнө ${fmt(row.memory!.code)} кодыг баталсан. AI одоо ${fmt(row.code)} кодыг санал болгож байна. Зөвийг нь сонгоно уу.`;
  if (row.result.clarifying_question && !row.edited) return row.result.clarifying_question;
  if (needsNat(row)) return natsFor(row.result, row.code).length ? pickNatReason(row.result, row.code) : NO_NAT;
  if (row.result.decided_by !== "agent") return "Кодыг шалгаад батална уу.";
  const rival = row.edited ? null : borderRival(row.result, row.code, row.nat);
  if (rival)
    return `AI-ийн код болон хайлтын эхний кодын (${fmt(rival.code)}) гаалийн шаардлага өөр байна (${rival.flags
      .map((f) => FLAG_LABEL[f])
      .join(", ")}). Зөвийг нь сонгоно уу.`;
  if (choices(row).length > 1) return "Өөр өөр код санал болгосон байна. Зөвийг нь сонгоно уу.";
  if (row.supplierHs && !inCandidates(row.result, row.supplierHs))
    return `Нийлүүлэгчийн код (${fmt(row.supplierHs)}) AI-ийн кодтой таарахгүй байна. Кодыг шалгана уу.`;
  return "Кодыг шалгана уу. Буруу бол өөр код сонгоно уу.";
}

export const READY_LABEL: Record<ReadyBy, string | null> = {
  memory: "Өмнө баталсан",
  similar: "Төстэй барааг өмнө баталсан",
  supplier: "Нийлүүлэгчийн кодтой таарсан",
  sure: null,
  clarified: null,
};
