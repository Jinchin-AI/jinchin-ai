"use client";

import { useState } from "react";
import type { AgentStep, ClassifyResult } from "@/lib/api";
import { buildMap, STEP_LABEL, stepOf, type MapChapter, type MapLeaf } from "@/lib/decision-map";
import { formatCode } from "@/lib/hs";
import { CheckIcon } from "./icons";

type Props = {
  result: Pick<ClassifyResult, "candidates" | "search_top" | "notes_used" | "code" | "code_text" | "code_text_mn" | "steps">;
  /** The code in use now: the AI's, or one the person picked. */
  chosen: string;
  /** The person picked the code, not the AI. */
  edited?: boolean;
  /** Pick another code from the map. */
  onPick?: (hs6: string) => void;
  disabled?: boolean;
  /** How many chapters, headings per chapter and codes per heading show before "show all". */
  preview?: number;
};

const list = (xs: string[]) => xs.map((c) => `${c}-р`).join(", ");

/** The short view: the first `n` of each level, always keeping the chosen code and the model's first pick. */
function trim(chapters: MapChapter[], n: number): MapChapter[] {
  const keep = <T,>(xs: T[], must: (x: T) => boolean) => xs.filter((x, i) => i < n || must(x));
  const leafMust = (l: MapLeaf) => l.chosen || l.modelTop;
  return keep(chapters, (c) => c.hasChosen || c.headings.some((h) => h.leaves.some(leafMust))).map((c) => ({
    ...c,
    headings: keep(c.headings, (h) => h.hasChosen || h.leaves.some(leafMust)).map((h) => ({ ...h, leaves: keep(h.leaves, leafMust) })),
  }));
}

const count = (chapters: MapChapter[]) => chapters.reduce((n, c) => n + c.headings.reduce((k, h) => k + h.leaves.length, 0), 0);

function story(m: ReturnType<typeof buildMap>, edited: boolean, steps: AgentStep[]): string {
  const found = `Манай сургасан загвар БТКУС-ийн кодуудаас хамгийн ойр ${m.offered}-ыг олсон.`;
  const read = m.notesRead.length > 0 ? ` ${list(m.notesRead)} бүлгийн тайлбарыг уншаад` : "";
  if (edited) {
    return m.outside
      ? `${found} Таны сонгосон ${formatCode(m.chosen)} код энэ жагсаалтад байгаагүй.`
      : `${found} Та ${formatCode(m.chosen)} кодыг сонгосон.`;
  }
  if (m.outside) {
    const looked = steps.some((s) => stepOf(s).tool === "lookup_heading");
    return `${found} Зөв код энэ жагсаалтад байгаагүй тул AI${looked ? " зүйлийн бүх кодыг шалгаж" : read} ${formatCode(m.chosen)} кодыг олсон.`;
  }
  if (m.agreed) return `${found} AI${read} загварын 1-р сонголт ${formatCode(m.chosen)} кодыг зөв гэж баталсан.`;
  return `${found} Загварын 1-р сонголт ${m.modelTop ? formatCode(m.modelTop) : "өөр"} байсан ч AI${read} ${formatCode(m.chosen)} кодыг сонгосон.`;
}

function Bar({ leaf }: { leaf: MapLeaf }) {
  if (leaf.similarity === null) return <span className="text-xs text-ink/65">жагсаалтаас гадуур</span>;
  const fill = leaf.chosen ? "bg-brand" : leaf.modelTop ? "bg-ink/50" : "bg-ink/20";
  return (
    <span className="flex items-center gap-2">
      <span className="relative h-1.5 w-24 overflow-hidden rounded-full bg-ink/[0.07] sm:w-28" aria-hidden>
        <span className={`absolute inset-y-0 left-0 rounded-full ${fill}`} style={{ width: `${Math.max(4, leaf.similarity * 100)}%` }} />
      </span>
      <span className="tabular w-9 text-xs text-ink/65">{leaf.similarity.toFixed(2)}</span>
    </span>
  );
}

function Leaf({ leaf, onPick, disabled }: { leaf: MapLeaf; onPick?: (hs6: string) => void; disabled?: boolean }) {
  const body = (
    <>
      <span className={`tabular w-[4.5rem] shrink-0 font-semibold ${leaf.chosen ? "text-brand" : ""}`}>{formatCode(leaf.hs6)}</span>
      <Bar leaf={leaf} />
      <span className={`min-w-0 flex-1 basis-40 truncate ${leaf.chosen ? "font-medium text-ink" : "text-ink/70"}`} title={leaf.label}>
        {leaf.label}
      </span>
      {leaf.chosen && (
        <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-brand/10 px-2 py-0.5 text-[11px] font-semibold text-brand-strong">
          <CheckIcon className="size-3" /> Сонгосон
        </span>
      )}
      {leaf.modelTop && !leaf.chosen && (
        <span className="shrink-0 rounded-full bg-ink/[0.07] px-2 py-0.5 text-[11px] font-semibold text-ink/70">Загварын 1-р</span>
      )}
    </>
  );
  const row = "flex w-full flex-wrap items-center gap-x-3 gap-y-1 rounded-lg px-2 py-1.5 text-left text-[13px]";
  if (!onPick || leaf.chosen) return <div className={`${row} ${leaf.chosen ? "bg-brand/[0.06]" : ""}`}>{body}</div>;
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={() => onPick(leaf.hs6)}
      aria-label={`${formatCode(leaf.hs6)} кодыг сонгох: ${leaf.label}`}
      className={`${row} hover:bg-ink/[0.04] focus-visible:outline-2 focus-visible:outline-brand disabled:cursor-not-allowed`}
    >
      {body}
    </button>
  );
}

export function DecisionMap({ result, chosen, edited = false, onPick, disabled, preview = 3 }: Props) {
  const [all, setAll] = useState(false);
  const m = buildMap(result, chosen);
  if (m.offered === 0) return null;
  const steps = result.steps ?? [];

  const chapters = all ? m.chapters : trim(m.chapters, preview);
  const hidden = count(m.chapters) - count(chapters);

  return (
    <section aria-label="Шийдвэрийн зураглал" className="flex flex-col gap-4 rounded-2xl bg-paper p-5">
      <div className="flex flex-col gap-1.5">
        <p className="text-xs font-medium text-ink/70">Шийдвэрийн зураглал</p>
        <p className="text-[15px] leading-[22px]">{story(m, edited, steps)}</p>
      </div>

      {steps.length > 0 && !edited && (
        <ol aria-label="AI-ийн алхмууд" className="flex flex-wrap items-center gap-x-1.5 gap-y-2 text-xs">
          {steps.map((raw, k) => {
            const s = stepOf(raw);
            return (
              <li key={k} className="flex items-center gap-1.5">
                {k > 0 && (
                  <span aria-hidden className="text-ink/30">
                    →
                  </span>
                )}
                <span className="flex max-w-[20rem] items-center gap-1.5 rounded-full border border-ink/10 py-1 pr-2.5 pl-1" title={s.summary}>
                  <span className="tabular flex size-5 shrink-0 items-center justify-center rounded-full bg-brand/10 text-[11px] font-semibold text-brand-strong">
                    {k + 1}
                  </span>
                  <span className="shrink-0 font-semibold">{(s.tool && STEP_LABEL[s.tool]) || "Алхам"}</span>
                  <span className="truncate text-ink/65">{s.summary}</span>
                </span>
              </li>
            );
          })}
        </ol>
      )}

      <ul className="flex flex-col gap-3">
        {chapters.map((c) => (
          <li key={c.code} className="flex flex-col gap-1.5">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className={`tabular rounded-md px-1.5 py-0.5 text-xs font-bold ${c.hasChosen ? "bg-brand/10 text-brand-strong" : "bg-ink/[0.06]"}`}>
                {c.code}
              </span>
              <span className={`min-w-0 flex-1 truncate text-[13px] ${c.hasChosen ? "font-semibold" : "text-ink/70"}`} title={c.label}>
                {c.label || `${c.code}-р бүлэг`}
              </span>
              {c.notesRead && (
                <span className="shrink-0 rounded-full border border-brand/30 px-2 py-0.5 text-[11px] font-medium text-brand">Тайлбарыг уншсан</span>
              )}
            </div>
            <ul className="ml-2.5 flex flex-col gap-1.5">
              {c.headings.map((h) => (
                <li key={h.code} className={`flex flex-col gap-0.5 border-l-2 pl-3 ${h.hasChosen ? "border-brand" : "border-ink/10"}`}>
                  <p className="flex min-w-0 items-baseline gap-2 text-[13px]">
                    <span className={`tabular shrink-0 font-semibold ${h.hasChosen ? "" : "text-ink/70"}`}>{h.code}</span>
                    <span className="truncate text-ink/65" title={h.label}>
                      {h.label}
                    </span>
                  </p>
                  <div className="flex flex-col">
                    {h.leaves.map((l) => (
                      <Leaf key={l.hs6} leaf={l} onPick={onPick} disabled={disabled} />
                    ))}
                  </div>
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink/65">
        <span>Зураас: манай загварын тохирол (0–1).</span>
        {onPick && <span>Өөр код дээр дарж сонгоно.</span>}
        {(hidden > 0 || all) && (
          <button type="button" onClick={() => setAll((v) => !v)} className="ml-auto font-semibold text-brand underline-offset-4 hover:underline">
            {all ? "Хураах" : `Бүгдийг харах (${m.offered})`}
          </button>
        )}
      </div>
    </section>
  );
}
