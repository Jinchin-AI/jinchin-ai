import { sumCosts, TAX_NAME, type CostSettings, type RowCost, type TaxKind } from "@/lib/cost";
import type { Fx } from "@/lib/fx";
import { mnt } from "@/lib/money";
import { CertificateBox, CurrencyField, Field, NumberInput, OriginField, RateField } from "../cost-fields";
import { EstimateNote, LedgerLine } from "../cost-ledger";
import { outline } from "./styles";

/** Taxes and landed cost of the whole invoice. Closed until the clerk asks, unless the invoice already has prices. */
export function CostPanel({ s, set, fx, list, open, setOpen }: {
  s: CostSettings;
  set: (patch: Partial<CostSettings>) => void;
  fx: Fx;
  list: RowCost[];
  open: boolean;
  setOpen: (open: boolean) => void;
}) {
  if (!open)
    return (
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl bg-paper px-4 py-3 text-sm">
        <button type="button" onClick={() => setOpen(true)} className={outline}>
          Татвар тооцох
        </button>
        <span className="text-ink/65">Бараа бүрийн үнийг оруулбал гаалийн татвар, НӨАТ, онцгой татвар гарна. Тооцоог энэ браузерт хийнэ.</span>
      </div>
    );

  const total = sumCosts(list);
  const kinds = (Object.keys(total.taxes) as TaxKind[]).filter((k) => k === "duty" || k === "vat" || total.taxes[k] > 0);
  const noCode = list.filter((r) => r.state === "code").length;
  const noQty = list.filter((r) => r.state === "done" && r.cost.total == null).length;
  const other = total.missing - noCode - noQty;
  const missing = [noCode && `${noCode} бараанд 8 оронтой код`, noQty && `${noQty} бараанд тоо хэмжээ`, other && `${other} бараанд үнэ`].filter(Boolean).join(", ");

  return (
    <section aria-label="Татвар, өртгийн тооцоо" className="grid gap-x-8 gap-y-5 rounded-2xl bg-paper p-4 sm:p-5 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
      <div className="flex flex-col gap-3">
        <div className="flex items-baseline gap-3">
          <h2 className="text-base font-semibold">Татвар, өртгийн тооцоо</h2>
          <button type="button" onClick={() => setOpen(false)} className="ml-auto text-sm text-ink/60 underline-offset-4 hover:underline">
            Хаах
          </button>
        </div>
        <p className="text-[13px] text-ink/65">Тооцоог энэ браузерт хийнэ. Үнэ, тээврийн зардлыг хаашаа ч илгээхгүй.</p>
        <div className="grid grid-cols-2 gap-x-3 gap-y-3 sm:grid-cols-3">
          <CurrencyField s={s} set={set} required />
          <RateField s={s} set={set} fx={fx} />
          <Field label="Тээвэр, даатгал" hint="Үнэд ороогүй бол нийт дүнг бичнэ">
            {(id) => <NumberInput id={id} value={s.freight} onChange={(freight) => set({ freight })} placeholder={s.currency ?? "0"} />}
          </Field>
          <div className="col-span-2">
            <OriginField value={s.origin} onChange={(origin) => set({ origin })} hint="Нэхэмжлэхэд улсыг нь бичээгүй бараанд хэрэглэнэ" />
          </div>
        </div>
        <CertificateBox checked={s.certificate} onChange={(certificate) => set({ certificate })} />
      </div>

      <div className="flex flex-col gap-3 text-sm">
        <dl className="flex flex-col gap-1.5">
          <LedgerLine name="Гаалийн үнэ" note={`${total.counted} бараа`} amount={total.value} />
          {kinds.map((k) => (
            <LedgerLine key={k} name={TAX_NAME[k]} amount={total.taxes[k]} />
          ))}
          <div className="mt-1 flex flex-col gap-1.5 border-t border-ink/15 pt-2">
            <LedgerLine name="Нийт татвар" amount={total.total} strong />
            <LedgerLine name="Импортын нийт өртөг" amount={total.landed} strong />
          </div>
        </dl>
        {total.saves >= 1 && (
          <p className="text-[13px] font-medium text-brand">Гарал үүслийн гэрчилгээ бүрдүүлбэл {mnt(total.saves)} хэмнэх боломжтой.</p>
        )}
        {total.saved >= 1 && <p className="text-[13px] font-medium text-brand">Гарал үүслийн гэрчилгээгээр {mnt(total.saved)} хэмнэлээ.</p>}
        {missing && <p className="text-[13px] text-warn">Тооцоонд ороогүй: {missing} дутуу.</p>}
        <EstimateNote />
      </div>
    </section>
  );
}
