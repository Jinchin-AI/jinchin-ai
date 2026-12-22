import { unitBy, unitLabel } from "@/lib/border";
import { rateLabels, type RowCost } from "@/lib/cost";
import { mnt, parseAmount, percent } from "@/lib/money";
import { declQuantity, natsFor, type Row } from "@/lib/rows";
import { NumberInput, OriginField } from "../cost-fields";
import { CostLedger } from "../cost-ledger";

const small = "tabular w-[88px] rounded-md border bg-paper px-2 py-0.5 text-xs text-ink focus:border-brand focus:outline-2 focus:outline-brand/25";

/** The line's taxes: only the rates until there is a value, then the amount. */
export function CostCell({ r, i, c, currency, editable, onValue, onQty }: {
  r: Row;
  i: number;
  c: RowCost;
  currency: string | null;
  /** The cost panel is open: the clerk can type values. */
  editable: boolean;
  onValue: (v: string) => void;
  onQty: (v: string) => void;
}) {
  if (c.state === "rates") return <p className="text-xs text-ink/65">gaali.mn дээр татварын хувь хэмжээ алга</p>;
  const q = declQuantity(r);
  const labels = c.state === "code" ? [] : rateLabels(c.code, q.unit);
  const total = c.state === "done" ? c.cost.total : null;
  const deal = c.state === "done" ? c.cost.deal : null;
  // Excise and fuel tax are charged per unit. The unit box under the code already asks when the invoice counts in another unit.
  const perUnit = c.state === "done" && c.cost.taxes.some((t) => t.perUnit);
  const asked = !!r.line?.qty && (q.needsInput || r.declQty !== undefined);
  const askQty = editable && perUnit && !asked && (r.declQty !== undefined || !q.qty);

  return (
    <div className="flex flex-col gap-1">
      {total != null && <p className="tabular text-[15px] leading-tight font-semibold">{mnt(total)}</p>}
      {c.state === "code" ? (
        <p className="text-xs text-ink/65">8 оронтой кодоо сонговол татвар гарна</p>
      ) : (
        <p className="text-xs text-ink/65">{labels.map((l) => `${l.name} ${l.rate}`).join(" · ")}</p>
      )}
      {deal && (deal.applied ? (
        <p className="text-xs font-medium text-brand">
          {deal.name}: гаалийн татвар {percent(deal.rate)}
        </p>
      ) : (
        deal.saves >= 1 && <p className="text-xs font-medium text-brand">Гэрчилгээтэй бол −{mnt(deal.saves)}</p>
      ))}
      {perUnit && total == null && asked && <p className="text-xs text-warn">Тоо хэмжээг {unitBy(q.unit)} оруулна уу</p>}
      {askQty && (
        <label className="flex items-center gap-1.5 text-xs text-ink/65">
          <NumberInput value={r.declQty ?? ""} onChange={onQty} required label={`${i + 1}-р барааны тоо хэмжээ, ${unitBy(q.unit)}`} className={small} />
          {unitLabel(q.unit)}
        </label>
      )}
      {editable && c.state !== "code" && (
        <label className="flex items-center gap-1.5 text-xs text-ink/65">
          <NumberInput
            value={r.value ?? r.line?.amount ?? ""}
            onChange={onValue}
            label={`${i + 1}-р барааны үнэ`}
            placeholder="Үнэ"
            className={small}
          />
          {currency}
        </label>
      )}
    </div>
  );
}

/** The full receipt of one line, in its details. */
export function RowLedger({ r, c, onOrigin }: { r: Row; c: RowCost; onOrigin: (code: string) => void }) {
  if (c.state !== "done") return null;
  const nat = natsFor(r.result, r.code).find((n) => n.code === c.code);
  return (
    <div className="mt-3 grid gap-x-6 gap-y-3 rounded-xl bg-paper p-4 sm:grid-cols-[minmax(0,1fr)_180px]">
      <CostLedger cost={c.cost} qty={parseAmount(declQuantity(r).qty)} measure={nat?.measure} />
      <OriginField value={c.origin} onChange={(code) => onOrigin(code ?? "")} />
    </div>
  );
}
