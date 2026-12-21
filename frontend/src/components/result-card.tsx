"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import type { AgentStep, ClassifyResult } from "@/lib/api";
import type { ClarifyStep } from "@/lib/clarify";
import { rateLabels } from "@/lib/cost";
import { narrowNats } from "@/lib/details";
import { auditOf, newId, saveDecision } from "@/lib/decisions";
import { codePath, formatCode, formatNatCode, gaaliUrl, leafText } from "@/lib/hs";
import { percent } from "@/lib/money";
import { preferences } from "@/lib/origin";
import { can } from "@/lib/roles";
import { natFromLine, natOf, natsFor, NO_NAT, pickNatReason } from "@/lib/rows";
import { Answering, ClarifyError, ClarifySteps, type ClarifyFailure } from "./clarify-steps";
import { ConfidenceBadge } from "./confidence-badge";
import { AlertIcon, ArrowIcon, CheckIcon, CopyIcon } from "./icons";
import { LookupCost } from "./lookup-cost";
import { useMe } from "./use-me";

type Decision = "accepted" | "review";
type Save = { state: "idle" } | { state: "saving"; decision: Decision } | { state: "saved"; decision: Decision; code: string } | { state: "error"; message: string };

const pill =
  "rounded-full px-1 py-[11px] text-[13px] font-semibold sm:px-[22px] sm:text-sm transition-colors outline-offset-2 focus-visible:outline-2 focus-visible:outline-brand disabled:cursor-not-allowed disabled:opacity-50";

const TOOL_LABEL: Record<string, string> = {
  translate: "Орчуулга",
  wording: "Тарифын нэршил",
  search_btkus: "Хайлт",
  gaali_notes: "gaali.mn-ийн тайлбар",
  lookup_heading: "Зүйлийн жагсаалт",
  re_search: "Дахин хайлт",
  gir_decide: "Сонгосон код",
};

function formatStep(step: AgentStep): { tool?: string; summary: string } {
  return typeof step === "string" ? { summary: step } : step;
}

export function ResultCard({
  result,
  onNewSearch,
  onClarify,
  steps = [],
  answering = null,
  failure = null,
}: {
  result: ClassifyResult;
  onNewSearch: () => void;
  /** `nat` is the 8-digit code shown when the answer was given. */
  onClarify?: (answer: string, nat: string | null) => void;
  /** The AI's questions answered so far. This result already includes them. */
  steps?: ClarifyStep[];
  /** The answer being processed. Nothing can be decided until it is done. */
  answering?: string | null;
  failure?: ClarifyFailure | null;
}) {
  const [selected, setSelected] = useState(result.code);
  const [pickedNat, setPickedNat] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [clarify, setClarify] = useState("");
  const [copied, setCopied] = useState(false);
  const [save, setSave] = useState<Save>({ state: "idle" });
  const saving = save.state === "saving";
  const locked = saving || answering !== null;
  const given = answering ?? failure?.answer;
  const decision = save.state === "saved" ? save.decision : null;
  const me = useMe();
  // Until the role is known, show the full set; the server decides what is stored anyway.
  const approver = !me || can(me.role, "approve");
  // A senior or admin checks escalations in the queue; a declarant's own go up and show in the history.
  const seesQueue = !!me && (me.role === "senior" || me.role === "admin");

  const chosen = result.candidates.find((c) => c.hs6 === selected) ?? result.candidates[0];
  const changed = selected !== result.code;
  const others = result.candidates.filter((c) => c.hs6 !== selected);
  const nats = natsFor(result, chosen.hs6);
  const fromLine = natFromLine(result, chosen.hs6);
  const nat8 = natOf(result, chosen.hs6, pickedNat ?? fromLine?.code);
  const pickNat = nats.length > 1;
  const [allNats, setAllNats] = useState(false);
  const fits = allNats ? nats : narrowNats(result.description, nats).fits;
  const shown = editing ? others : others.slice(0, 2);

  function choose(hs6: string) {
    setSelected(hs6);
    setPickedNat(null);
    setSave({ state: "idle" });
    setEditing(false);
  }

  const unsaved = useRef<{ key: string; id: string } | null>(null);

  async function decide(decision: Decision) {
    if (decision === "accepted" && !nat8) return;
    setSave({ state: "saving", decision });
    // The same decision keeps its id when it is saved again after an error.
    const key = [result.description, result.code, chosen.hs6, nat8, decision].join("|");
    if (unsaved.current?.key !== key) unsaved.current = { key, id: newId() };
    try {
      await saveDecision({
        id: unsaved.current.id,
        description: result.description,
        suggested_code: result.code,
        chosen_code: chosen.hs6,
        status: decision,
        candidates: result.candidates,
        ...auditOf(result, nat8),
      });
      unsaved.current = null;
      setSave({ state: "saved", decision, code: nat8 ?? chosen.hs6 });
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
            {!nat8 ? "6 оронтой код. Мэдүүлэгт 8 оронтой код бичнэ" : changed ? "Таны сонгосон код" : "Мэдүүлэгт бичих код"}
          </p>
          <div className="relative flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(nat8 ?? chosen.hs6);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1600);
                } catch {}
              }}
              title="Кодыг хуулах"
              className="group inline-flex flex-wrap items-center gap-2 rounded-xl text-left transition-colors hover:text-brand focus-visible:outline-2 focus-visible:outline-brand"
            >
              <span className="tabular text-[40px] leading-none font-bold tracking-[-0.8px] sm:text-[48px]">
                {nat8 ? formatNatCode(nat8) : formatCode(chosen.hs6)}
              </span>
              <span className="inline-flex items-center gap-1 rounded-full border border-ink/15 bg-paper px-2 py-1 text-xs font-medium text-ink/60 group-hover:border-brand/40 group-hover:text-brand">
                <CopyIcon className="size-3.5" />
                {copied ? "Хуулсан" : "Хуулах"}
              </span>
            </button>
            {changed ? (
              <span className="rounded-full border border-ink/20 px-2.5 py-[5px] text-[13px] font-semibold text-ink/75">
                Гараар сонгосон
              </span>
            ) : (
              <ConfidenceBadge result={result} clarified={steps.length > 0} nat={nat8} />
            )}
          </div>
          {!nat8 && (
            <p id="nat-missing" className="flex max-w-[460px] items-start gap-1.5 text-sm text-warn">
              <AlertIcon className="mt-0.5 size-3.5 shrink-0" />
              {pickNat ? pickNatReason(result, chosen.hs6) : NO_NAT}
            </p>
          )}
          {fromLine && nat8 === fromLine.code && <p className="text-sm text-brand">«{fromLine.by}» гэж бичсэн тул энэ 8 оронтой кодыг сонгосон.</p>}
        </div>

        <div
          className={`grid w-full gap-2 sm:ml-auto sm:flex sm:w-auto sm:items-center sm:gap-2.5 ${approver ? "grid-cols-3" : "grid-cols-2"}`}
        >
          {approver ? (
            <button
              type="button"
              className={`${pill} bg-brand text-on-brand hover:bg-brand-strong`}
              onClick={() => decide("accepted")}
              disabled={locked || decision !== null || !nat8}
              aria-describedby={nat8 ? undefined : "nat-missing"}
            >
              {saving && save.decision === "accepted" ? "Хадгалж байна…" : "Батлах"}
            </button>
          ) : (
            <button
              type="button"
              className={`${pill} bg-brand text-on-brand hover:bg-brand-strong`}
              onClick={() => decide("review")}
              disabled={locked || decision !== null}
            >
              {saving ? "Илгээж байна…" : "Мэдүүлэгчид илгээх"}
            </button>
          )}
          <button
            type="button"
            className={`${pill} border border-ink/20 hover:bg-ink/5`}
            aria-expanded={editing}
            onClick={() => setEditing((v) => !v)}
            disabled={locked || decision !== null}
          >
            {editing ? "Болих" : "Код солих"}
          </button>
          {approver && (
            <button
              type="button"
              className={`${pill} border border-ink/20 hover:bg-ink/5`}
              onClick={() => decide("review")}
              disabled={locked || decision !== null}
            >
              {saving && save.decision === "review" ? "Хадгалж байна…" : "Хянуулах"}
            </button>
          )}
        </div>
      </div>

      {save.state === "saved" && (
        <div
          role="status"
          className={`flex flex-wrap items-center gap-2 rounded-2xl px-4 py-3 text-sm ${
            save.decision === "accepted" || !approver ? "bg-brand/10 text-brand" : "bg-warn/10 text-warn"
          }`}
        >
          {save.decision === "accepted" || !approver ? <CheckIcon className="size-4" /> : <AlertIcon className="size-4" />}
          <span className="font-semibold">
            {save.decision === "accepted"
              ? `${formatNatCode(save.code)} кодыг баталж, түүхэнд хадгаллаа.`
              : !approver
                ? `${formatNatCode(save.code)} кодыг мэдүүлэгчид шалгуулахаар илгээлээ.`
                : `${formatNatCode(save.code)} кодыг ахлахад хянуулахаар илгээлээ.`}
          </span>
          <Link
            href={save.decision === "review" && seesQueue ? "/queue" : "/history"}
            className="text-ink/70 underline underline-offset-4 hover:text-ink"
          >
            {save.decision === "review" && seesQueue ? "Хянах барааг харах" : "Түүх харах"}
          </Link>
          <button
            type="button"
            onClick={onNewSearch}
            className="ml-auto font-semibold text-ink underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-brand"
          >
            Өөр бараа хайх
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

      {/* The question comes first: its answer can change the code. */}
      {steps.length > 0 && (
        <div className="flex flex-col gap-2 rounded-2xl bg-paper p-5">
          <p className="text-xs font-medium text-ink/60">Таны хариулт</p>
          <ClarifySteps steps={steps} />
        </div>
      )}
      {!changed && result.clarifying_question && onClarify && decision === null && (
        <form
          className="flex flex-col gap-2.5 rounded-2xl bg-warn/[0.08] p-5"
          onSubmit={(e) => {
            e.preventDefault();
            const ans = clarify.trim();
            if (ans && !locked) onClarify(ans, nat8);
          }}
        >
          <p className="text-xs font-semibold text-warn">Нэмэлт мэдээлэл хэрэгтэй</p>
          <p className="text-[15px] font-medium text-ink/90">{result.clarifying_question}</p>
          {result.quick_replies && result.quick_replies.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {result.quick_replies.map((opt) => (
                <button
                  key={opt}
                  type="button"
                  disabled={locked}
                  aria-pressed={given === opt}
                  onClick={() => onClarify(opt, nat8)}
                  className={`rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${
                    given === opt
                      ? "border-brand bg-brand text-on-brand disabled:opacity-80"
                      : "border-brand/30 bg-paper text-brand hover:bg-brand hover:text-on-brand disabled:opacity-50"
                  }`}
                >
                  {opt}
                </button>
              ))}
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            <input
              value={clarify}
              onChange={(e) => setClarify(e.target.value)}
              placeholder="Эсвэл өөрөө бичих…"
              aria-label="Хариултаа бичих"
              disabled={locked}
              className="min-w-0 flex-1 basis-[160px] disabled:opacity-50 rounded-full border border-ink/20 bg-paper px-3 py-1.5 text-sm placeholder:text-ink/45 focus:border-brand focus:outline-2 focus:outline-brand/25"
            />
            <button
              type="submit"
              disabled={locked || !clarify.trim()}
              className="rounded-full bg-brand px-3.5 py-1.5 text-xs font-semibold text-on-brand hover:bg-brand-strong disabled:opacity-50"
            >
              Хариулах
            </button>
          </div>
          {answering !== null && <Answering answer={answering} />}
          {failure && <ClarifyError failure={failure} onRetry={locked ? undefined : () => onClarify(failure.answer, nat8)} />}
        </form>
      )}

      {/* Chapter → heading → subheading */}
      <ol aria-label="Бүлэг, зүйл, дэд зүйл" className="grid gap-3 md:grid-cols-[1fr_auto_1fr_auto_1fr]">
        {codePath(chosen.hs6, chosen.text_mn || chosen.text).map((step, i, all) => (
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
      {chosen.text_mn && <p className="-mt-2 text-xs text-ink/50">{chosen.text.replaceAll(" > ", " › ")}</p>}

      {/* Official gaali.mn 8-digit national codes */}
      {nats.length > 0 && (
        <div className="flex flex-col gap-2 rounded-2xl bg-paper p-5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-ink/70">
              gaali.mn дээрх 8 оронтой код ({nats.length})
            </p>
            <a
              href={gaaliUrl(nats[0].gaali_id)}
              target="_blank"
              rel="noreferrer"
              className="text-xs font-semibold text-brand underline-offset-4 hover:underline"
            >
              gaali.mn дээр харах ↗
            </a>
          </div>
          <ul className="flex flex-col divide-y divide-ink/10">
            {fits.map((n) => (
              <li key={n.code} className="flex flex-wrap items-start gap-2 py-2 first:pt-0 last:pb-0">
                {pickNat && (
                  <input
                    type="radio"
                    name="nat-code"
                    id={`nat-${n.code}`}
                    checked={nat8 === n.code}
                    onChange={() => {
                      setPickedNat(n.code);
                      setSave({ state: "idle" });
                    }}
                    disabled={locked || decision !== null}
                    aria-label={`${formatNatCode(n.code)} ${n.mn || n.en}`}
                    className="mt-0.5 size-4 shrink-0 cursor-pointer accent-brand"
                  />
                )}
                <a
                  href={gaaliUrl(n.gaali_id)}
                  target="_blank"
                  rel="noreferrer"
                  className="tabular shrink-0 text-sm font-semibold text-ink hover:text-brand"
                >
                  {formatNatCode(n.code)}
                </a>
                <label
                  htmlFor={pickNat ? `nat-${n.code}` : undefined}
                  className={`min-w-[min(220px,100%)] flex-1 text-sm text-ink/80 ${pickNat ? "cursor-pointer" : ""}`}
                >
                  {n.mn || n.en}
                </label>
                <div className="flex flex-wrap gap-1">
                  {rateLabels(n.code, n.measure).map((t) => (
                    <span key={t.name} className="tabular rounded-full bg-ink/[0.06] px-2 py-0.5 text-[11px] font-medium text-ink/75">
                      {t.name} {t.rate}
                    </span>
                  ))}
                  {preferences(n.code, null).map((p) => (
                    <span
                      key={p.kind}
                      title={`${p.name}: гарал үүслийн гэрчилгээтэй бол гаалийн татвар ${percent(p.rate)}`}
                      className="tabular rounded-full bg-brand/10 px-2 py-0.5 text-[11px] font-semibold text-brand"
                    >
                      {p.name} {percent(p.rate)}
                    </span>
                  ))}
                  {n.lab_required && (
                    <span className="rounded-full bg-warn/10 px-2 py-0.5 text-[11px] font-semibold text-warn">
                      Лаб. дүгнэлт
                    </span>
                  )}
                  {n.gs_license && (
                    <span className="rounded-full bg-warn/10 px-2 py-0.5 text-[11px] font-semibold text-warn">
                      Лиценз
                    </span>
                  )}
                </div>
              </li>
            ))}
          </ul>
          {fits.length < nats.length && (
            <button type="button" onClick={() => setAllNats(true)} className="self-start text-sm text-ink/65 underline-offset-4 hover:underline">
              Барааны тайлбартай таарахгүй {nats.length - fits.length} кодыг мөн харах
            </button>
          )}
        </div>
      )}

      {nats.length > 0 && <LookupCost nats={nats} nat8={nat8} />}

      <div className="grid grid-cols-1 gap-4 wrap-anywhere md:grid-cols-2">
        {/* Reason */}
        <div className="flex flex-col gap-1.5 self-start rounded-2xl bg-paper p-5">
          <p className="text-xs font-medium text-ink/70">Үндэслэл</p>
          <p className="text-[15px] leading-[22px]">
            {changed ? "Энэ кодыг AI-ийн санал болгосон кодын оронд гараар сонгосон." : result.reason}
          </p>
          {!changed && result.gir_rule && <p className="text-[13px] text-ink/70">Ангиллын дүрэм: {result.gir_rule}</p>}
          {!changed && result.notes_used && result.notes_used.length > 0 && (
            <details className="mt-1 text-[13px]">
              <summary className="cursor-pointer py-1 font-medium text-ink/70 hover:text-ink">
                AI-д өгсөн бүлгийн тайлбар ({result.notes_used.map((n) => `${n.chapter}-р бүлэг`).join(", ")})
              </summary>
              <p className="mt-1 text-xs text-ink/55">
                Үндэслэлд энд байхгүй тайлбар иш татсан бол gaali.mn дээрээс шалгана уу.
              </p>
              {result.notes_used.map((n) => (
                <blockquote
                  key={n.chapter}
                  className="mt-2 max-h-48 overflow-y-auto whitespace-pre-line rounded-lg bg-ink/[0.04] p-3 text-[13px] leading-5 text-ink/80"
                >
                  <span className="mb-1 block text-xs font-semibold text-ink/60">{n.chapter}-р бүлэг (эхний хэсэг)</span>
                  {n.excerpt}
                </blockquote>
              ))}
            </details>
          )}
          {!changed && result.steps && result.steps.length > 0 && (
            <div className="mt-2 border-t border-ink/10 pt-3 text-[13px]">
              <p className="mb-2 text-xs font-medium text-ink/60">AI-ийн алхмууд ({result.steps.length})</p>
              <ol className="flex flex-col gap-1.5 text-ink/80">
                {result.steps.map((raw, idx) => {
                  const s = formatStep(raw);
                  const isRetry = s.tool === "re_search" || s.tool === "lookup_heading";
                  return (
                    <li key={idx} className="flex items-start gap-2">
                      <span className="tabular mt-0.5 shrink-0 text-xs text-ink/45">{idx + 1}.</span>
                      <span>
                        {s.tool && (
                          <span
                            className={`mr-1.5 inline-block rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                              isRetry ? "bg-warn/15 text-warn" : "bg-brand/10 text-brand"
                            }`}
                          >
                            {TOOL_LABEL[s.tool] ?? s.tool}
                          </span>
                        )}
                        {s.summary}
                      </span>
                    </li>
                  );
                })}
              </ol>
            </div>
          )}
        </div>

        {/* Alternatives */}
        <div className="flex flex-col gap-2 rounded-2xl bg-paper p-5">
          <p className="text-xs text-ink/70 font-medium">
            {editing ? `Боломжит бүх код (${result.candidates.length})` : "Бусад боломжит код"}
          </p>
          <ul className={editing ? "max-h-[320px] overflow-y-auto" : ""}>
            {shown.map((c) => (
              <li key={c.hs6} className="border-b border-ink/10 last:border-b-0">
                <button
                  type="button"
                  onClick={() => choose(c.hs6)}
                  disabled={locked || decision !== null}
                  aria-label={`${formatCode(c.hs6)} кодыг сонгох: ${leafText(c.text)}`}
                  className="flex w-full items-center gap-3 rounded-lg py-2.5 text-left hover:bg-ink/[0.03] focus-visible:outline-2 focus-visible:outline-brand"
                >
                  <span className="tabular w-[62px] shrink-0 text-[15px] font-semibold">{formatCode(c.hs6)}</span>
                  <span className="tabular w-8 shrink-0 text-[13px] text-ink/70">{c.similarity.toFixed(2)}</span>
                  <span className="line-clamp-2 flex-1 text-sm text-ink/75">{leafText(c.text_mn || c.text)}</span>
                  {c.hs6 === result.code && (
                    <span className="shrink-0 rounded-full bg-brand/10 px-2 py-0.5 text-xs font-semibold text-brand">
                      AI-ийн санал
                    </span>
                  )}
                </button>
              </li>
            ))}
          </ul>
          <p className="text-xs text-ink/50">Тохирох код дээр дарж сонгоно уу.</p>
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
