import type { RowCost } from "@/lib/cost";
import { formatCode, formatNatCode } from "@/lib/hs";
import { mnt } from "@/lib/money";
import { codeName, READY_LABEL, STATE_LABEL, type Row } from "@/lib/rows";
import type { TypedCode } from "@/lib/typed-code";
import { ClarifySteps } from "../clarify-steps";
import { CheckIcon, ChevronIcon } from "../icons";
import { CostCell, RowLedger } from "./cost-cell";
import { CodePicker, Flags, NatPicker, Quantity, Why } from "./row-parts";

/** One product in the list. The reason, the taxes and other codes stay closed until asked for. */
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
  const tax = cost.state === "done" && cost.cost.total != null ? mnt(cost.cost.total) : null;
  const by = !r.edited && r.readyBy ? READY_LABEL[r.readyBy] : null;

  return (
    <li className="border-b border-ink/10 last:border-b-0">
      <div className="grid grid-cols-[1.25rem_minmax(0,1fr)_auto] items-start gap-x-3 gap-y-1 px-4 py-4 md:px-5 lg:grid-cols-[1.25rem_minmax(0,1.1fr)_minmax(0,1fr)_8.5rem_8.5rem]">
        <span className="tabular pt-0.5 text-xs text-ink/55">{i + 1}</span>
        <p className="text-[15px] leading-snug font-medium break-words">{r.source}</p>
        <div className="min-w-0 max-lg:col-start-2 max-lg:row-start-2">
          <p className={`tabular text-[18px] leading-tight font-bold ${r.state === "ready" ? "" : "text-ink/55"}`}>{r.nat ? formatNatCode(r.nat) : formatCode(r.code)}</p>
          <p className="truncate text-xs text-ink/60" title={name}>
            {name}
          </p>
          <Quantity r={r} i={i} onQty={onQty} />
        </div>
        <div className="max-lg:col-start-2 max-lg:row-start-3 lg:text-right">
          {editCost ? (
            <CostCell r={r} i={i} c={cost} currency={currency} editable onValue={onValue} onQty={onQty} />
          ) : (
            tax && (
              <p className="tabular pt-0.5 text-sm text-ink/75">
                <span className="text-xs text-ink/60 lg:hidden">Татвар </span>
                {tax}
              </p>
            )
          )}
        </div>
        <div className="flex items-center justify-end gap-1 max-lg:col-start-3 max-lg:row-start-1">
          {r.state === "ready" ? (
            <span title={STATE_LABEL.ready} className="flex size-7 items-center justify-center rounded-full bg-brand/10 text-brand">
              <CheckIcon className="size-4" />
              <span className="sr-only">{STATE_LABEL.ready}</span>
            </span>
          ) : r.state === "check" ? (
            <button type="button" onClick={onAsk} className="rounded-full bg-warn/10 px-3 py-1 text-xs font-semibold whitespace-nowrap text-warn hover:bg-warn/20 focus-visible:outline-2 focus-visible:outline-brand">
              {r.asked ? "Хариу хүлээнэ" : "Хариулах"}
            </button>
          ) : (
            <span className="text-xs font-semibold whitespace-nowrap text-ink/60">{STATE_LABEL.senior}</span>
          )}
          <button
            type="button"
            onClick={onToggle}
            aria-expanded={open}
            aria-label={`${i + 1}-р барааны дэлгэрэнгүй`}
            className="rounded-full p-1.5 text-ink/50 hover:bg-ink/5 hover:text-ink"
          >
            <ChevronIcon className={`size-4 transition-transform ${open ? "rotate-180" : ""}`} />
          </button>
        </div>
      </div>

      {open && (
        <div className="anim-expand flex flex-col gap-3 bg-ink/[0.02] px-4 py-4 text-sm md:px-5 lg:pl-[3.25rem]">
          {r.clarified && <ClarifySteps steps={r.clarified} />}
          {(by || r.natBy || r.supplierHs) && (
            <p className="text-xs text-brand">
              {[by, r.natBy && `«${r.natBy}» гэж бичсэн тул сонгосон`, r.supplierHs && `Нийлүүлэгчийн код: ${formatCode(r.supplierHs)}`].filter(Boolean).join(" · ")}
            </p>
          )}
          <Why row={r} />
          <Flags r={r} />
          <RowLedger r={r} c={cost} onOrigin={onOrigin} />
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <CodePicker r={r} i={i} onCode={onCode} onTyped={onTyped} />
            <NatPicker r={r} i={i} onNat={onNat} />
            <button type="button" onClick={() => onSenior(r.state !== "senior")} className="text-ink/65 underline-offset-4 hover:underline">
              {r.state === "senior" ? "Хянуулахаа болих" : "Ахлахаар хянуулах"}
            </button>
          </div>
        </div>
      )}
    </li>
  );
}
