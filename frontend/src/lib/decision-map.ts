// How a code was reached: the trained model's candidates grouped chapter > heading > code,
// with the AI's pick, the model's own first pick and the chapters whose notes the AI read.
import type { AgentStep, ClassifyResult } from "./api";

export type MapLeaf = {
  hs6: string;
  label: string;
  /** The trained model's cosine similarity; null for a code the model did not list (typed, or found by the agent). */
  similarity: number | null;
  rank: number | null;
  chosen: boolean;
  modelTop: boolean;
};
export type MapHeading = { code: string; label: string; leaves: MapLeaf[]; best: number; hasChosen: boolean };
export type MapChapter = { code: string; label: string; headings: MapHeading[]; best: number; hasChosen: boolean; notesRead: boolean };

export type DecisionMap = {
  chapters: MapChapter[];
  /** Codes the model offered. */
  offered: number;
  modelTop: string | null;
  chosen: string;
  /** The final code was the model's own first pick. */
  agreed: boolean;
  /** The final code was not among the model's codes. */
  outside: boolean;
  notesRead: string[];
};

export const STEP_LABEL: Record<string, string> = {
  translate: "Орчуулга",
  wording: "Тарифын нэршил",
  search_btkus: "Хайлт",
  gaali_notes: "gaali.mn-ийн тайлбар",
  lookup_heading: "Зүйлийн жагсаалт",
  re_search: "Дахин хайлт",
  gir_decide: "Сонгосон код",
};

export function stepOf(raw: AgentStep): { tool?: string; summary: string } {
  return typeof raw === "string" ? { summary: raw } : raw;
}

/** "Chapter > Heading > Sub > Leaf" split into the three levels shown. */
function levels(text: string): [string, string, string] {
  const p = text.split(" > ");
  return [p[0] ?? "", p[1] ?? "", p.slice(2).join(" › ") || p[p.length - 1] || ""];
}

const byBest = <T extends { best: number }>(a: T, b: T) => b.best - a.best;

export function buildMap(result: Pick<ClassifyResult, "candidates" | "search_top" | "notes_used" | "code" | "code_text" | "code_text_mn">, chosen: string): DecisionMap {
  const ranked = [...result.candidates].sort((a, b) => a.rank - b.rank);
  const modelTop = result.search_top ?? ranked[0]?.hs6 ?? null;
  const notesRead = [...new Set((result.notes_used ?? []).map((n) => String(n.chapter).padStart(2, "0")))];

  const leaves: (MapLeaf & { text: string })[] = ranked.map((c) => ({
    hs6: c.hs6,
    text: c.text_mn || c.text,
    label: levels(c.text_mn || c.text)[2],
    similarity: c.similarity,
    rank: c.rank,
    chosen: c.hs6 === chosen,
    modelTop: c.hs6 === modelTop,
  }));
  const outside = !leaves.some((l) => l.chosen);
  if (outside && /^\d{6}$/.test(chosen)) {
    const text = chosen === result.code ? result.code_text_mn || result.code_text : "";
    leaves.push({ hs6: chosen, text, label: levels(text)[2] || "Жагсаалтаас гадуурх код", similarity: null, rank: null, chosen: true, modelTop: false });
  }

  const chapters = new Map<string, MapChapter>();
  for (const l of leaves) {
    const [ch, hd] = levels(l.text);
    const c2 = l.hs6.slice(0, 2);
    const c4 = l.hs6.slice(0, 4);
    let chapter = chapters.get(c2);
    if (!chapter) {
      chapter = { code: c2, label: ch, headings: [], best: 0, hasChosen: false, notesRead: notesRead.includes(c2) };
      chapters.set(c2, chapter);
    }
    if (!chapter.label && ch) chapter.label = ch;
    let heading = chapter.headings.find((h) => h.code === c4);
    if (!heading) {
      heading = { code: c4, label: hd, leaves: [], best: 0, hasChosen: false };
      chapter.headings.push(heading);
    }
    if (!heading.label && hd) heading.label = hd;
    const { text: _text, ...leaf } = l;
    void _text;
    heading.leaves.push(leaf);
    const s = l.similarity ?? 0;
    heading.best = Math.max(heading.best, s);
    chapter.best = Math.max(chapter.best, s);
    if (l.chosen) heading.hasChosen = chapter.hasChosen = true;
  }
  const list = [...chapters.values()].sort(byBest);
  for (const c of list) {
    c.headings.sort(byBest);
    for (const h of c.headings) h.leaves.sort((a, b) => (b.similarity ?? -1) - (a.similarity ?? -1));
  }
  // The chosen code's chapter and heading come first, so the path reads top-down.
  list.sort((a, b) => Number(b.hasChosen) - Number(a.hasChosen));
  for (const c of list) c.headings.sort((a, b) => Number(b.hasChosen) - Number(a.hasChosen));

  return {
    chapters: list,
    offered: result.candidates.length,
    modelTop,
    chosen,
    agreed: modelTop === chosen,
    outside,
    notesRead,
  };
}
