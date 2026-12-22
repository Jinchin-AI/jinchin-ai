// How much could go wrong with a code, and why. Rules a person can check, not a probability: it is kept apart from
// the search's similarity (how close the words are) and from the AI's confidence (what the AI says of itself).
import type { Decision } from "../decisions";
import { formatCode, REVIEW_THRESHOLD } from "../hs";
import { rateOf } from "../tariff";
import { natFor, natsOf } from "./nat-codes";

export type Risk = { level: "high" | "medium" | "low"; why: string[] };

/** Search results this close to the best one are real alternatives. */
const CLOSE = 0.05;
const VERY_UNSURE = 0.5;

const duty = (hs6: string, nat?: string | null) => {
  const code = natFor(hs6, nat) ?? natsOf(hs6)[0];
  return code ? (rateOf(code, "mfn")?.value ?? null) : null;
};
const excise = (hs6: string) => natsOf(hs6).some((c) => rateOf(c, "excise"));

/** `missing`: facts the declarant said are not known. */
export function riskOf(d: Pick<Decision, "suggested_code" | "chosen_code" | "nat_code" | "confidence" | "candidates">, missing: string[] = []): Risk {
  const why: string[] = [];
  const sure = d.confidence;
  if (sure == null) why.push("AI итгэлийн түвшингээ өгөөгүй");
  else if (sure < REVIEW_THRESHOLD) why.push(`AI-ийн итгэл бага: ${Math.round(sure * 100)}%`);
  if (missing.length > 0) why.push("Барааны мэдээлэл дутуу");
  if (d.chosen_code !== d.suggested_code) why.push("Илгээгч AI-ийн кодоос өөрийг сонгосон");

  const found = d.candidates.filter((c) => c.similarity > 0).toSorted((a, b) => b.similarity - a.similarity);
  const rivals = found.filter((c) => c.hs6 !== d.chosen_code && c.similarity >= found[0].similarity - CLOSE);
  if (rivals.some((c) => c.hs6.slice(0, 4) !== d.chosen_code.slice(0, 4))) why.push("Хайлтад өөр зүйлийн код ойролцоо гарсан");
  const costly = rivals.find((c) => duty(c.hs6) !== duty(d.chosen_code, d.nat_code) || excise(c.hs6) !== excise(d.chosen_code));
  if (costly) why.push(`Ойролцоо ${formatCode(costly.hs6)} кодын татвар өөр`);
  if (!natFor(d.chosen_code, d.nat_code)) why.push("8 оронтой код сонгоогүй");

  const level = why.length >= 3 || (sure != null && sure < VERY_UNSURE) ? "high" : why.length > 0 ? "medium" : "low";
  return { level, why };
}
