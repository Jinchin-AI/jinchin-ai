"use client";

import Link from "next/link";
import { useState } from "react";
import type { ClassifyResult } from "@/lib/api";
import { saveDecision } from "@/lib/decisions";
import { codePath, formatCode, leafText } from "@/lib/hs";
import { ConfidenceBadge } from "./confidence-badge";
import { AlertIcon, ArrowIcon, CheckIcon } from "./icons";

type Decision = "accepted" | "review";
type Save = { state: "idle" } | { state: "saving"; decision: Decision } | { state: "saved"; decision: Decision; code: string } | { state: "error"; message: string };

const pill =
  "rounded-full px-2 py-[11px] text-[13px] font-semibold sm:px-[22px] sm:text-sm transition-colors outline-offset-2 focus-visible:outline-2 focus-visible:outline-brand disabled:cursor-not-allowed disabled:opacity-50";

export function ResultCard({ result, onNewSearch }: { result: ClassifyResult; onNewSearch: () => void }) {
  const [selected, setSelected] = useState(result.code);
  const [editing, setEditing] = useState(false);
  const [save, setSave] = useState<Save>({ state: "idle" });
  const saving = save.state === "saving";
  const decision = save.state === "saved" ? save.decision : null;

  const chosen = result.candidates.find((c) => c.hs6 === selected) ?? result.candidates[0];
  const changed = selected !== result.code;
  const others = result.candidates.filter((c) => c.hs6 !== selected);
  const shown = editing ? others : others.slice(0, 2);

  function choose(hs6: string) {
    setSelected(hs6);
    setSave({ state: "idle" });
    setEditing(false);
  }

  async function decide(decision: Decision) {
    setSave({ state: "saving", decision });
    try {
      await saveDecision({
        description: result.description,
        suggested_code: result.code,
        chosen_code: chosen.hs6,
        status: decision,
        candidates: result.candidates,
      });
      setSave({ state: "saved", decision, code: chosen.hs6 });
    } catch (e) {
      setSave({ state: "error", message: e instanceof Error ? e.message : String(e) });
    }
  }

  return (
    <section aria-label="Үр дүн" className="flex w-full flex-col gap-5 rounded-3xl bg-ink/[0.03] p-5 md:p-8">
      {/* Code + actions */}
      <div className="flex flex-wrap items-center gap-6">
        <div className="flex flex-col gap-1.5">
          <p className="text-xs font-medium text-ink/70">
            {changed ? "Зуучлагчийн сонгосон 6 оронтой код" : "6 оронтой код"}
          </p>
          <div className="flex flex-wrap items-center gap-4">
            <p className="tabular text-[52px] leading-none font-bold tracking-[-1.04px]">{formatCode(chosen.hs6)}</p>
            {changed ? (
              <span className="rounded-full border border-ink/20 px-2.5 py-[5px] text-[13px] font-semibold text-ink/75">
                Гараар сонгосон
              </span>
            ) : (
              <ConfidenceBadge confidence={result.confidence} needsReview={result.needs_review} />
            )}
          </div>
        </div>

        <div className="grid w-full grid-cols-3 gap-2 sm:ml-auto sm:flex sm:w-auto sm:items-center sm:gap-2.5">
          <button
            type="button"
            className={`${pill} bg-brand text-white hover:bg-brand-strong`}
            onClick={() => decide("accepted")}
            disabled={saving || decision !== null}
          >
            {saving && save.decision === "accepted" ? "Хадгалж байна…" : "Батлах"}
          </button>
          <button
            type="button"
            className={`${pill} border border-ink/20 hover:bg-ink/5`}
            aria-expanded={editing}
            onClick={() => setEditing((v) => !v)}
            disabled={saving || decision !== null}
          >
            {editing ? "Болих" : "Засах"}
          </button>
          <button
            type="button"
            className={`${pill} border border-ink/20 hover:bg-ink/5`}
            onClick={() => decide("review")}
            disabled={saving || decision !== null}
          >
            {saving && save.decision === "review" ? "Хадгалж байна…" : "Хянуулах"}
          </button>
        </div>
      </div>

      {save.state === "saved" && (
        <div
          role="status"
          className={`flex flex-wrap items-center gap-2 rounded-2xl px-4 py-3 text-sm ${
            save.decision === "accepted" ? "bg-brand/10 text-brand" : "bg-warn/10 text-warn"
          }`}
        >
          {save.decision === "accepted" ? <CheckIcon className="size-4" /> : <AlertIcon className="size-4" />}
          <span className="font-semibold">
            {save.decision === "accepted"
              ? `${formatCode(save.code)} батлагдаж хадгалагдлаа.`
              : `${formatCode(save.code)} хянах дараалалд илгээгдлээ.`}
          </span>
          <Link
            href={save.decision === "accepted" ? "/history" : "/queue"}
            className="text-ink/70 underline underline-offset-4 hover:text-ink"
          >
            {save.decision === "accepted" ? "Түүх харах" : "Дараалал харах"}
          </Link>
          <button
            type="button"
            onClick={onNewSearch}
            className="ml-auto font-semibold text-ink underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-brand"
          >
            Шинэ хайлт
          </button>
        </div>
      )}

      {save.state === "error" && (
        <div role="alert" className="flex flex-wrap items-center gap-2 rounded-2xl bg-warn/10 px-4 py-3 text-sm text-warn">
          <AlertIcon className="size-4" />
          <span className="font-semibold">Хадгалж чадсангүй.</span>
          <span className="text-ink/75">{save.message}</span>
        </div>
      )}

      {/* Chapter → heading → subheading */}
      <ol aria-label="Кодын зам" className="grid gap-3 md:grid-cols-[1fr_auto_1fr_auto_1fr]">
        {codePath(chosen.hs6, chosen.text).map((step, i, all) => (
          <li key={step.level} className="contents">
            <div className="flex flex-col gap-0.5">
              <span className="text-xs text-ink/70">
                {step.level} <span className="tabular font-semibold text-ink/80">{step.code}</span>
              </span>
              <span className={`text-sm font-medium ${i === all.length - 1 ? "text-brand" : ""}`}>{step.text}</span>
            </div>
            {i < all.length - 1 && <ArrowIcon className="mt-5 hidden size-4 shrink-0 text-ink/50 md:block" />}
          </li>
        ))}
      </ol>

      <div className="grid gap-4 md:grid-cols-2">
        {/* Reason */}
        <div className="flex flex-col gap-1.5 self-start rounded-2xl bg-white p-5">
          <p className="text-xs font-medium text-ink/70">Шалтгаан</p>
          <p className="text-[15px] leading-[22px]">
            {changed ? "Зуучлагч нэр дэвшигчдээс гараар сонгосон." : result.reason}
          </p>
          {!changed && result.gir_rule && <p className="text-[13px] text-ink/70">Дүрэм (GIR): {result.gir_rule}</p>}
          {!changed && result.decided_by === "retrieval" && (
            <p className="text-[13px] text-ink/70">
              GIR дүрмээр сонгож, итгэлийн түвшин гаргах AI агент дараагийн хувилбарт нэмэгдэнэ.
            </p>
          )}
        </div>

        {/* Alternatives */}
        <div className="flex flex-col gap-2 rounded-2xl bg-white p-5">
          <p className="text-xs font-medium text-ink/70">
            {editing ? `Бүх нэр дэвшигч (${result.candidates.length})` : "Бусад нэр дэвшигч"}
          </p>
          <ul className={editing ? "max-h-[320px] overflow-y-auto" : ""}>
            {shown.map((c) => (
              <li key={c.hs6} className="border-b border-ink/10 last:border-b-0">
                <button
                  type="button"
                  onClick={() => choose(c.hs6)}
                  disabled={decision !== null}
                  aria-label={`${formatCode(c.hs6)} кодыг сонгох: ${leafText(c.text)}`}
                  className="flex w-full items-center gap-3 rounded-lg py-2.5 text-left hover:bg-ink/[0.03] focus-visible:outline-2 focus-visible:outline-brand"
                >
                  <span className="tabular w-[62px] shrink-0 text-[15px] font-semibold">{formatCode(c.hs6)}</span>
                  <span className="tabular w-8 shrink-0 text-[13px] text-ink/70">{c.similarity.toFixed(2)}</span>
                  <span className="line-clamp-2 flex-1 text-sm text-ink/75">{leafText(c.text)}</span>
                  {c.hs6 === result.code && (
                    <span className="shrink-0 rounded-full bg-brand/10 px-2 py-0.5 text-xs font-semibold text-brand">
                      AI санал
                    </span>
                  )}
                </button>
              </li>
            ))}
          </ul>
          <p className="text-xs text-ink/50">Тоо нь ойролцоо байдал, магадлал биш. Дарж сонгоно.</p>
          {!editing && others.length > shown.length && (
            <button
              type="button"
              onClick={() => setEditing(true)}
              className="self-start text-sm font-semibold text-brand underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-brand"
            >
              Бүгдийг харах ({result.candidates.length})
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
