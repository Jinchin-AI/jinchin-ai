import { useState } from "react";
import { FLAG_LABEL } from "@/lib/border";
import type { RowCost } from "@/lib/cost";
import { narrowNats } from "@/lib/details";
import { formatCode, formatNatCode } from "@/lib/hs";
import { borderRival, checkReason, choices, codeFlags, natsFor, needsNat, READY_LABEL, type Row } from "@/lib/rows";
import { Answering, ClarifyError, ClarifySteps, type ClarifyFailure } from "../clarify-steps";
import { AlertIcon, ChevronIcon } from "../icons";
import { CostCell, RowLedger } from "./cost-cell";
import { Border, CodePicker, NatPicker, stepOf, Why } from "./row-parts";
import { CodeReveal, StatusChip } from "./status";
import { replyChip, replyChosen } from "./styles";

/** Short code name a clerk can read: national leaf, then its heading ("Хөвөн · … цамц"). */
function codeName(r: Row): string {
  const cand = r.result.candidates.find((c) => c.hs6 === r.code);
  const path = (cand?.text_mn || cand?.text || r.result.code_text).split(" > ");
  const heading = (path[1] ?? "").replace(/\.$/, "");
  const leaf = natsFor(r.result, r.code).find((n) => n.code === r.nat)?.mn || path[path.length - 1];
  return heading && leaf.length < 40 ? `${leaf} · ${heading}` : leaf;
}

/** GIR 1 and 6 apply to nearly every item; only show the rule when it is a less common one. */
function notableRule(rule: string | null): string | null {
  return rule && /GIR\s*[2-5]/i.test(rule) ? rule : null;
}

function declCode(row: Row): string {
  return row.nat ? formatNatCode(row.nat) : formatCode(row.code);
}

/** One product in the table: its code, what has to be checked, and its details. */
export function GoodsRow({
  i,
  r,
  cost,
  currency,
  showCost,
  open,
  onToggle,
  answer,
  onAnswer,
  onReply,
  busy,
  error,
  onConfirm,
  onNat,
  onCode,
  onSenior,
  onQty,
  onValue,
  onOrigin,
}: {
  i: number;
  r: Row;
  cost: RowCost;
  currency: string | null;
  /** The cost panel is open. */
  showCost: boolean;
  open: boolean;
  onToggle: () => void;
  answer: string;
  onAnswer: (v: string) => void;
  onReply: (v: string) => void;
  busy: { index: number; answer: string } | null;
  error?: ClarifyFailure | null;
  onConfirm: () => void;
  onNat: (code: string) => void;
  onCode: (hs6: string) => void;
  onSenior: (to: boolean) => void;
  onQty: (v: string) => void;
  onValue: (v: string) => void;
  onOrigin: (code: string) => void;
}) {
  const nats = natsFor(r.result, r.code);
  const askNat = r.state === "check" && needsNat(r);
  const [allNats, setAllNats] = useState(false);
  const fits = askNat ? narrowNats(r.result.description, nats).fits : nats;
  const question = r.state === "check" && !r.edited ? r.result.clarifying_question : null;
  const working = busy?.index === i;
  /** The answer being processed, or the one that failed. */
  const given = working ? busy.answer : error?.answer;
  const retried = !!r.result.steps?.some((s) => {
    const t = stepOf(s).tool;
    return t === "re_search" || t === "lookup_heading";
  });
  const needsWork = r.state === "check";
  // Until an 8-digit code is picked, the current code cannot be approved from here.
  const options = choices(r).filter((c) => !askNat || c.code !== r.code);
  const rival = r.state === "check" && !r.edited ? borderRival(r.result, r.code, r.nat) : null;
  const name = codeName(r);
  const tint = needsWork ? "bg-warn/[0.05]" : "";
  const edge = needsWork ? "shadow-[inset_3px_0_0_var(--color-warn)]" : "";
  const rule = notableRule(r.result.gir_rule);

  return (
    <>
      <tr
        id={`row-${i}`}
        className={`anim-row-in ${r.state === "ready" ? "anim-land-ok" : tint} ${needsWork || open ? "" : "border-b border-ink/10"} align-top`}
      >
        <td className={`tabular px-4 py-3 text-ink/45 max-lg:row-span-3 max-lg:px-3 ${edge}`}>{i + 1}</td>
        <td className="px-2 py-3">
          <p className="text-[15px] leading-snug font-medium">{r.source}</p>
          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-ink/60">
            <span className="lg:hidden">
              <StatusChip state={r.state} />
            </span>
            {r.state === "ready" && r.edited && <span>Гараар сонгосон</span>}
            {!r.edited && r.readyBy && READY_LABEL[r.readyBy] && (
              <span className="rounded-full bg-brand/10 px-2 py-0.5 font-semibold text-brand">
                {READY_LABEL[r.readyBy]}
                {r.fromMemory && r.result.code !== r.code ? ` · AI: ${formatCode(r.result.code)}` : ""}
              </span>
            )}
            {!r.edited && rule && <span className="rounded-full bg-ink/[0.05] px-2 py-0.5">{rule}</span>}
            {!r.edited && retried && <span className="rounded-full bg-ink/[0.05] px-2 py-0.5">Дахин хайж зассан</span>}
          </div>
          {r.clarified && (
            <div className="mt-2">
              <ClarifySteps steps={r.clarified} />
            </div>
          )}
        </td>
        <td className="px-2 py-3 max-lg:col-start-2 max-lg:row-start-2 max-lg:pt-0">
          <CodeReveal code={declCode(r)} />
          <p className="mt-0.5 line-clamp-2 text-xs text-ink/60" title={name}>
            {name}
          </p>
          {r.natBy && <p className="mt-0.5 text-xs text-brand">«{r.natBy}» гэснээс сонгов</p>}
          {r.supplierHs && (
            <p className={`mt-0.5 text-xs ${r.supplierHs === r.code ? "text-brand" : "text-ink/50"}`}>
              Нийлүүлэгч: <span className="tabular">{formatCode(r.supplierHs)}</span>
            </p>
          )}
          <Border r={r} i={i} onQty={onQty} />
        </td>
        <td className="px-2 py-3 max-lg:col-start-2 max-lg:row-start-3 max-lg:pt-0">
          <CostCell r={r} i={i} c={cost} currency={currency} editable={showCost} onValue={onValue} onQty={onQty} />
        </td>
        <td className="hidden px-2 py-3 lg:table-cell">
          <StatusChip state={r.state} stamp />
        </td>
        <td className="px-2 py-2.5 text-right max-lg:col-start-3 max-lg:row-start-1">
          <button
            type="button"
            onClick={onToggle}
            aria-expanded={open}
            aria-label={`${i + 1}-р барааны дэлгэрэнгүй`}
            title="Үндэслэл харах, код солих"
            className="rounded-full p-1.5 text-ink/55 hover:bg-ink/5 hover:text-ink"
          >
            <ChevronIcon className={`size-4 transition-transform ${open ? "rotate-180" : ""}`} />
          </button>
        </td>
      </tr>

      {needsWork && (
        <tr id={`work-${i}`} className={`${tint} ${open ? "" : "border-b border-ink/10"}`}>
          <td className={edge} />
          <td colSpan={5} className="anim-expand px-2 pb-3">
            <p className="flex items-start gap-1.5 text-warn">
              <AlertIcon className="mt-0.5 size-3.5 shrink-0" />
              <span>
                <span className="font-semibold">Шалгах: </span>
                {checkReason(r)}
              </span>
            </p>
            {question && (
              <>
                {/* The line above can be about something else, e.g. an earlier approval with another code. */}
                {question !== checkReason(r) && <p className="mt-2 text-sm font-medium">{question}</p>}
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  {(r.result.quick_replies ?? []).map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      disabled={busy !== null}
                      aria-pressed={given === opt}
                      onClick={() => onReply(opt)}
                      className={given === opt ? replyChosen : replyChip}
                    >
                      {opt}
                    </button>
                  ))}
                  <input
                    value={answer}
                    onChange={(e) => onAnswer(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && onReply(answer)}
                    placeholder="эсвэл өөрөө бичих…"
                    aria-label="Тодруулга бичих"
                    disabled={busy !== null}
                    className="min-w-0 flex-1 basis-[180px] rounded-full border border-ink/20 bg-paper px-3 py-1.5 text-sm focus:border-brand focus:outline-2 focus:outline-brand/25 disabled:opacity-50"
                  />
                  <button type="button" disabled={busy !== null || !answer.trim()} onClick={() => onReply(answer)} className={replyChip}>
                    Илгээх
                  </button>
                </div>
              </>
            )}
            {working && (
              <div className="mt-2">
                <Answering answer={busy.answer} />
              </div>
            )}
            {question && error && (
              <div className="mt-2">
                <ClarifyError failure={error} onRetry={busy === null ? () => onReply(error.answer) : undefined} />
              </div>
            )}
            {askNat && (
              <div className="mt-2 flex flex-wrap gap-2">
                {(allNats ? nats : fits).map((n) => (
                  <button key={n.code} type="button" onClick={() => onNat(n.code)} className={`${replyChip} text-left font-normal`}>
                    <span className="tabular font-semibold">{formatNatCode(n.code)}</span>
                    <span className="ml-1.5 text-ink/70">{n.mn}</span>
                  </button>
                ))}
                {!allNats && fits.length < nats.length && (
                  <button type="button" onClick={() => setAllNats(true)} className="px-2 text-sm text-ink/65 underline-offset-4 hover:underline">
                    Тайлбарт таарахгүй {nats.length - fits.length} кодыг харах
                  </button>
                )}
              </div>
            )}
            {r.memory && r.memory.code === r.code && !r.edited && (
              <p className="mt-2 flex flex-wrap items-center gap-2 text-sm text-ink/75">
                <span>
                  {r.memory.similar ? "Төстэй" : "Энэ"} барааг өмнө <span className="tabular font-semibold">{formatCode(r.memory.code)}</span> гэж баталсан
                  {r.memory.similar ? `: «${r.memory.description}»` : "."}
                </span>
                {!askNat && (
                  <button type="button" onClick={onConfirm} className={replyChip}>
                    Үүнийг авах
                  </button>
                )}
              </p>
            )}
            {options.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-2">
                {options.map(({ code, who }) => {
                  const c = r.result.candidates.find((x) => x.hs6 === code);
                  const fl = codeFlags(r.result, code, code === r.code ? r.nat : null);
                  const path = (c?.text_mn || c?.text || "").split(" > ");
                  const nats = c?.nat_codes ?? [];
                  const leaf = (nats.length === 1 ? nats[0].mn : "") || path[path.length - 1];
                  const label = [leaf, (path[1] ?? "").replace(/\.$/, "")].filter(Boolean).join(" · ");
                  return (
                    <button
                      key={code}
                      type="button"
                      onClick={() => (code === r.code ? onConfirm() : onCode(code))}
                      className={`${replyChip} text-left font-normal`}
                    >
                      <span className="mr-1.5 text-xs text-ink/55">{who}</span>
                      <span className="tabular font-semibold">{formatCode(code)}</span>
                      {label && (
                        <span className="ml-1.5 text-ink/75" title={label}>
                          {label.length > 70 ? `${label.slice(0, 70)}…` : label}
                        </span>
                      )}
                      {rival && (
                        <span className="ml-1.5 text-xs text-ink/55">
                          · {fl.length ? fl.map((f) => FLAG_LABEL[f]).join(", ") : "хил дээр нэмэлт шаардлагагүй"}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
            <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
              {!askNat && options.length === 0 && (
                <button type="button" onClick={onConfirm} className="rounded-full bg-brand px-4 py-1.5 font-semibold text-on-brand hover:bg-brand-strong">
                  Зөв
                </button>
              )}
              <CodePicker r={r} i={i} onCode={onCode} />
              {!askNat && <NatPicker r={r} i={i} onNat={onNat} />}
              <button type="button" onClick={() => onSenior(true)} className="text-ink/65 underline-offset-4 hover:underline">
                Ахлахад илгээх
              </button>
            </div>
          </td>
        </tr>
      )}

      {open && (
        <tr className="border-b border-ink/10 bg-ink/[0.02]">
          <td />
          <td colSpan={5} className="anim-expand px-2 pt-1 pb-4">
            <Why row={r} />
            {showCost && <RowLedger r={r} c={cost} onOrigin={onOrigin} />}
            {!needsWork && (
              <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
                <CodePicker r={r} i={i} onCode={onCode} />
                <NatPicker r={r} i={i} onNat={onNat} />
                {r.state === "senior" ? (
                  <button type="button" onClick={() => onSenior(false)} className="text-ink/65 underline-offset-4 hover:underline">
                    Ахлахаас буцаах
                  </button>
                ) : (
                  <button type="button" onClick={() => onSenior(true)} className="text-ink/65 underline-offset-4 hover:underline">
                    Ахлахад илгээх
                  </button>
                )}
              </div>
            )}
          </td>
        </tr>
      )}
    </>
  );
}
