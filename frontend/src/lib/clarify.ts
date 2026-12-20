// Answering the AI's questions: what is sent again, and what changed. Used by both pages.
import { ApiError, classify, classifyChunked, type ClassifyResult } from "./api";
import { MAX_DESCRIPTION } from "./file-check";
import { formatCode, formatNatCode, leafText } from "./hs";
import { natsFor } from "./rows";

export type CodeLabel = { code: string; name: string };
/** One answered question, with the code before and after it. */
export type ClarifyStep = { question: string; answer: string; from: CodeLabel; to: CodeLabel };

/** The answers that count: when the same question was asked again, only the latest one. */
export function answersOf(steps: Pick<ClarifyStep, "question" | "answer">[]): string[] {
  return [...new Map(steps.map((s) => [s.question.trim(), s.answer])).values()];
}

/** The description with every answer so far. A long description is cut, never the answers: the server cuts the end. */
export function withAnswers(source: string, answers: string[]): string {
  if (answers.length === 0) return source;
  const suffix = ` (${answers.join(", ")})`.slice(0, MAX_DESCRIPTION / 2);
  return source.slice(0, MAX_DESCRIPTION - suffix.length).replace(/[\uD800-\uDBFF]$/, "") + suffix;
}

export function codeLabel(result: ClassifyResult, hs6: string, nat: string | null): CodeLabel {
  const cand = result.candidates.find((c) => c.hs6 === hs6);
  const name = natsFor(result, hs6).find((n) => n.code === nat)?.mn || leafText(cand?.text_mn || cand?.text || result.code_text_mn || result.code_text || "");
  return { code: nat ? formatNatCode(nat) : formatCode(hs6), name };
}

/** Classify several products again, each with one new answer. Null where the AI did not answer this time. */
export async function reclassifyMany(list: { source: string; steps: ClarifyStep[]; question: string; answer: string }[]): Promise<(ClassifyResult | null)[]> {
  const texts = list.map((x) => withAnswers(x.source, answersOf([...x.steps, x])));
  const results = await classifyChunked(texts, { chunkSize: 10 });
  return results.map((r) => (r.decided_by === "agent" ? r : null));
}

/** Classify again with all answers. `steps` are the questions answered before this one. */
export async function reclassify(source: string, steps: ClarifyStep[], question: string, answer: string): Promise<ClassifyResult> {
  const next = await classify(withAnswers(source, answersOf([...steps, { question, answer }])));
  // Only the AI asks questions, so a search-only reply means it failed this time. It must not replace the AI's result.
  if (next.decided_by !== "agent") throw new ApiError("AI түр ажиллахгүй байна. Өмнөх үр дүн хэвээр үлдсэн.", "server");
  return next;
}
