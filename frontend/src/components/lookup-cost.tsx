"use client";

import { useState } from "react";
import type { NatCode } from "@/lib/api";
import { unitLabel } from "@/lib/border";
import { costOf, fxOf, rateNotes, type CostSettings } from "@/lib/cost";
import { parseAmount } from "@/lib/money";
import { rateOf, sameRates } from "@/lib/tariff";
import { CertificateBox, CurrencyField, Field, NO_SETTINGS, NumberInput, OriginField, RateField, useFx } from "./cost-fields";
import { CostLedger, EstimateNote } from "./cost-ledger";

/** Taxes and landed cost of one product. `nat8` is the 8-digit code in use, if there is one. */
export function LookupCost({ nats, nat8 }: { nats: NatCode[]; nat8: string | null }) {
  const [s, setSettings] = useState<CostSettings>({ ...NO_SETTINGS, currency: "USD" });
  const [value, setValue] = useState("");
  const [qty, setQty] = useState("");
  const fx = useFx();
  const set = (patch: Partial<CostSettings>) => setSettings((prev) => ({ ...prev, ...patch }));

  const code = nat8 ?? (sameRates(nats.map((n) => n.code)) ? nats[0].code : null);
  const nat = nats.find((n) => n.code === code);
  if (!code || !nat)
    return <p className="rounded-2xl bg-paper px-5 py-4 text-sm text-ink/65">8 оронтой кодоо сонговол татвар, өртгийг тооцно.</p>;
  if (!rateOf(code, "mfn") || !rateOf(code, "vat"))
    return <p className="rounded-2xl bg-paper px-5 py-4 text-sm text-ink/65">gaali.mn дээр энэ кодын татварын хувь хэмжээ алга.</p>;

  const perUnit = !!rateOf(code, "excise") || !!rateOf(code, "fuel");
  const unit = unitLabel(nat.measure);
  const amount = parseAmount(value);
  const rate = fxOf(s, fx.rates);
  const count = perUnit ? parseAmount(qty) : null;
  const cost = amount && rate ? costOf({ code, value: amount * rate, qty: count, origin: s.origin, certificate: s.certificate }) : null;

  return (
    <section aria-label="Татвар, өртгийн тооцоо" className="grid gap-x-8 gap-y-5 rounded-2xl bg-paper p-5 md:grid-cols-2">
      <div className="flex flex-col gap-3">
        <h2 className="text-xs font-medium text-ink/70">Татвар, өртгийн тооцоо</h2>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Гаалийн үнэ" hint="Тээвэр, даатгалын зардал орсон дүн">
            {(id) => <NumberInput id={id} value={value} onChange={setValue} placeholder="12,000" />}
          </Field>
          {perUnit && (
            <Field label={`Тоо хэмжээ, ${unit}`} hint="Онцгой, түлшний татварыг тоо хэмжээгээр бодно">
              {(id) => <NumberInput id={id} value={qty} onChange={setQty} required={!!amount} />}
            </Field>
          )}
          <CurrencyField s={s} set={set} />
          <RateField s={s} set={set} fx={fx} />
          <div className="col-span-2">
            <OriginField value={s.origin} onChange={(origin) => set({ origin })} />
          </div>
        </div>
        <CertificateBox checked={s.certificate} onChange={(certificate) => set({ certificate })} />
      </div>
      <div className="flex flex-col justify-between gap-3">
        {cost ? (
          <CostLedger cost={cost} qty={count} measure={nat.measure} />
        ) : (
          <div className="flex flex-col gap-2 text-sm text-ink/65">
            <p>Гаалийн үнийг оруулбал гаалийн татвар, НӨАТ, онцгой татвар болон импортын нийт өртөг гарна. Тооцоог энэ браузерт хийнэ, хаашаа ч илгээхгүй.</p>
            {rateNotes(code).map((n) => (
              <p key={n} className="text-[13px] text-warn">
                {n}
              </p>
            ))}
          </div>
        )}
        <EstimateNote />
      </div>
    </section>
  );
}
