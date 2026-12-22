import type { RowCost } from "@/lib/cost";
import { formatCode, formatNatCode } from "@/lib/hs";
import { checkerOf, escalation } from "@/lib/roles";
import { ESCALATE_REASON, type EscalateReason } from "@/lib/review-reasons";
import { checkReason, codeName, READY_LABEL, STATE_LABEL, type Row } from "@/lib/rows";
import type { TypedCode } from "@/lib/typed-code";
import { ClarifySteps } from "../clarify-steps";
import { DecisionMap } from "../decision-map";
import { useMe } from "../use-me";
import { AlertIcon, CheckIcon, ChevronIcon } from "../icons";
import { CostCell, RowLedger } from "./cost-cell";
import { CodePicker, Flags, NatPicker, PackFacts, Quantity, Why } from "./row-parts";
import { outline } from "./styles";

export const GOODS_GRID = "grid gap-x-3 lg:grid-cols-[1.25rem_minmax(0,1fr)_minmax(0,1fr)_11rem_8.75rem]";

/** One product in the list: its code, taxes, customs requirements and the open question. The reasoning opens below. */
export function GoodsItem({ i, r, cost, currency, editCost, open, onToggle, onAsk, onNat, onCode, onTyped, onSenior, onReason, onQty, onValue, onOrigin }: {
  i: number;
  r: Row;
  cost: RowCost;
  currency: string | null;
  /** The cost panel is open, so values can be typed. */
  editCost: boolean;
  open: boolean;
  onToggle: () => void;
  onAsk: () => void;
  onNat: (code: string) => void;
  onCode: (hs6: string) => void;
  onTyped: (c: TypedCode) => void;
  onSenior: (to: boolean) => void;
  /** Why it goes to a senior: only a declarant is asked. */
  onReason: (why: EscalateReason | undefined) => void;
  onQty: (v: string) => void;
  onValue: (v: string) => void;
  onOrigin: (code: string) => void;
}) {
  const name = codeName(r);
  const by = !r.edited && r.readyBy ? READY_LABEL[r.readyBy] : null;
  const check = r.state === "check";
  const me = useMe();
  const esc = me ? escalation(me.role) : null;

  return (
    <li id={`goods-${i}`} className={`scroll-mt-24 border-b border-ink/10 last:border-b-0 ${check ? "bg-warn/[0.04]" : ""}`}>
      <div className={`${GOODS_GRID} grid-cols-[1.25rem_minmax(0,1fr)_auto] items-start gap-y-2 px-4 py-4 md:px-5`}>
        <span className="tabular pt-0.5 text-xs text-ink/65">{i + 1}</span>
        <div className="min-w-0">
          <p className="text-[15px] leading-snug font-medium break-words">{r.source}</p>
          {(by || r.edited) && <p className="mt-0.5 text-xs text-brand">{r.edited ? "Гараар сонгосон" : by}</p>}
          <PackFacts r={r} />
        </div>
        <div className="min-w-0 max-lg:col-start-2 max-lg:row-start-2">
          <p className={`tabular text-[18px] leading-tight font-bold ${check ? "text-ink/65" : ""}`}>{r.nat ? formatNatCode(r.nat) : formatCode(r.code)}</p>
          <p className="line-clamp-2 text-xs text-ink/65" title={name}>
            {name}
          </p>
          {r.natBy && <p className="mt-0.5 text-xs text-brand">«{r.natBy}» гэж бичсэн тул сонгосон</p>}
          {r.supplierHs && (
            <p className={`mt-0.5 text-xs ${r.supplierHs === r.code ? "text-brand" : "text-ink/65"}`}>
              Нийлүүлэгчийн код: <span className="tabular">{formatCode(r.supplierHs)}</span>
            </p>
          )}
          <div className="mt-1.5 empty:hidden">
            <Flags r={r} />
          </div>
          <Quantity r={r} i={i} onQty={onQty} />
        </div>
        <div className="max-lg:col-start-2 max-lg:row-start-3">
          <CostCell r={r} i={i} c={cost} currency={currency} editable={editCost} onValue={onValue} onQty={onQty} />
        </div>
        <div className="flex items-center justify-between gap-1 max-lg:col-start-3 max-lg:row-start-1">
          <span
            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold ${r.state === "senior" ? "text-center leading-tight lg:max-w-24" : "whitespace-nowrap"} ${
              r.state === "ready" ? "bg-brand/10 text-brand-strong" : check ? "bg-warn/10 text-warn" : "bg-ink/[0.06] text-ink/75"
            }`}
          >
            {r.state === "ready" ? <CheckIcon /> : check && !r.asked ? <AlertIcon /> : null}
            {check && r.asked ? "Хариу хүлээнэ" : r.state === "senior" && me ? checkerOf(me.role) : STATE_LABEL[r.state]}
          </span>
          <button
            type="button"
            onClick={onToggle}
            aria-expanded={open}
            aria-label={`${i + 1}-р барааны дэлгэрэнгүй`}
            title="Үндэслэл харах, код солих"
            className="rounded-full p-1.5 text-ink/65 hover:bg-ink/5 hover:text-ink"
          >
            <ChevronIcon className={`size-4 transition-transform ${open ? "rotate-180" : ""}`} />
          </button>
        </div>
        {r.state === "senior" && me?.role === "broker" && (
          <label className="col-span-full flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ink/70 lg:col-start-2">
            Ахлахад шилжүүлэх шалтгаан
            <select value={r.why ?? ""} onChange={(e) => onReason((e.target.value || undefined) as EscalateReason | undefined)} className="max-w-full truncate rounded-xl border border-ink/20 bg-paper px-3 py-1.5 text-sm text-ink focus:border-brand focus:outline-2 focus:outline-brand/25">
              <option value="">Сонгоно уу</option>
              {Object.entries(ESCALATE_REASON)
                .filter(([k]) => k !== "other")
                .map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
            </select>
          </label>
        )}
        {check && (
          <div className="col-span-full flex flex-wrap items-center gap-x-4 gap-y-2 lg:col-start-2">
            <p className="min-w-0 flex-1 basis-64 text-sm text-warn">{checkReason(r)}</p>
            <button type="button" onClick={onAsk} className={`${outline} border-warn/40 text-warn`}>
              Хариулах
            </button>
          </div>
        )}
      </div>

      {open && (
        <div className="anim-expand flex flex-col gap-3 bg-ink/[0.02] px-4 py-4 text-sm md:px-5 lg:pl-[3.25rem]">
          {r.clarified && <ClarifySteps steps={r.clarified} />}
          <Why row={r} />
          <DecisionMap result={r.result} chosen={r.code} edited={r.edited} onPick={onCode} />
          <RowLedger r={r} c={cost} onOrigin={onOrigin} />
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <CodePicker r={r} i={i} onCode={onCode} onTyped={onTyped} />
            <NatPicker r={r} i={i} onNat={onNat} />
            {esc && (
              <button type="button" onClick={() => onSenior(r.state !== "senior")} className="text-ink/65 underline-offset-4 hover:underline">
                {r.state === "senior" ? esc.undo : esc.label}
              </button>
            )}
          </div>
        </div>
      )}
    </li>
  );
}
