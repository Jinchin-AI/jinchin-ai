import type { RowCost } from "@/lib/cost";
import { formatCode, formatNatCode } from "@/lib/hs";
import { escalation } from "@/lib/roles";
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
export function GoodsItem({ i, r, cost, currency, editCost, open, onToggle, onAsk, onNat, onCode, onTyped, onSenior, onQty, onValue, onOrigin }: {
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
        <span className="tabular pt-0.5 text-xs text-ink/55">{i + 1}</span>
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
            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold whitespace-nowrap ${
              r.state === "ready" ? "bg-brand/10 text-brand" : check ? "bg-warn/10 text-warn" : "bg-ink/[0.06] text-ink/75"
            }`}
          >
            {r.state === "ready" ? <CheckIcon /> : check && !r.asked ? <AlertIcon /> : null}
            {check && r.asked ? "Хариу хүлээнэ" : STATE_LABEL[r.state]}
          </span>
          <button
            type="button"
            onClick={onToggle}
            aria-expanded={open}
            aria-label={`${i + 1}-р барааны дэлгэрэнгүй`}
            title="Үндэслэл харах, код солих"
            className="rounded-full p-1.5 text-ink/60 hover:bg-ink/5 hover:text-ink"
          >
            <ChevronIcon className={`size-4 transition-transform ${open ? "rotate-180" : ""}`} />
          </button>
        </div>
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
