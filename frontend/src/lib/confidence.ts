// What the status badge on a single result says, and why. Same rule as invoice rows (rows.ts).
import type { ClassifyResult } from "./api";
import { REVIEW_THRESHOLD } from "./hs";
import { borderRival, natOf, natsFor, newRow, NO_NAT, STATE_LABEL } from "./rows";

export type BadgeInfo = { ready: boolean; label: string; why: string; confidence: string };

/** `nat` is the 8-digit code the clerk picked, when there are several. */
export function badgeInfo(full: ClassifyResult, clarified = false, nat: string | null = null): BadgeInfo {
  const result = withPicked(full, nat);
  const row = newRow(result, { clarified });
  const ready = row.state === "ready";
  const conf = result.confidence;
  return {
    ready,
    label: ready ? STATE_LABEL.ready : STATE_LABEL.check,
    why: ready ? "Анхааруулга алга. Батлахын өмнө кодоо нэг харна уу." : whyCheck(result, row.nat),
    confidence:
      conf == null
        ? "Тохирох магадлал: тооцоогүй."
        : `Тохирох магадлал: ${Math.round(conf * 100)}%. AI энэ кодыг хэр зөв гэж үзэж байгаагийн тооцоо, баталгаа биш.`,
  };
}

/** The result as if the picked 8-digit code were the only one. */
function withPicked(result: ClassifyResult, nat: string | null): ClassifyResult {
  if (!nat || natOf(result, result.code, nat) !== nat) return result;
  const nat_codes = natsFor(result, result.code).filter((n) => n.code === nat);
  return { ...result, nat_codes, candidates: result.candidates.map((c) => (c.hs6 === result.code ? { ...c, nat_codes } : c)) };
}

function whyCheck(result: ClassifyResult, nat: string | null): string {
  if (result.decided_by !== "agent") return "AI ажиллаагүй тул зөвхөн хайлтын хамгийн ойр кодыг харуулж байна.";
  if (result.clarifying_question?.trim()) return "Кодыг тодорхойлоход нэмэлт мэдээлэл хэрэгтэй. Доорх асуултад хариулна уу.";
  if (result.confidence == null) return "Магадлал тооцоогдоогүй тул кодыг нягтална уу.";
  if (result.confidence < REVIEW_THRESHOLD) return `Магадлал ${Math.round(REVIEW_THRESHOLD * 100)}%-иас бага тул кодыг нягтална уу.`;
  if (result.needs_review) return "Систем энэ кодыг нягтлах шаардлагатай гэж тэмдэглэсэн.";
  if (natsFor(result, result.code).length === 0) return NO_NAT;
  if (!nat) return "8 оронтой хэд хэдэн дэд код байна. Тохирохыг нь сонгоно уу.";
  if (borderRival(result, result.code, nat)) return "AI болон хайлтын 1-р код хил дээрх шаардлагаараа ялгаатай. Кодыг нягтална уу.";
  return "Магадлал автоматаар «Бэлэн» болгоход хүрэлцэхгүй байна. Кодыг нягтална уу.";
}
