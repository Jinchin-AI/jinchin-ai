"use client";

import { useActionState } from "react";
import { companyAction } from "@/app/company/actions";
import { QUOTE_DAYS, type Company } from "@/lib/company";
import { Card, primary } from "../dashboard/parts";
import { INPUT } from "../dashboard/shipment-forms";

const LABEL = "flex min-w-0 flex-col gap-1.5 text-sm font-medium";

export function CompanyForm({ c }: { c: Company }) {
  const [state, action, pending] = useActionState(companyAction, undefined);
  const of = (k: Exclude<keyof Company, "quoteDays">) => state?.typed?.[k] ?? c[k] ?? "";
  const days = Number(state?.typed?.quoteDays ?? c.quoteDays);
  const field = (name: Exclude<keyof Company, "quoteDays" | "terms">, label: string, more: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <label className={LABEL}>
      {label}
      <input name={name} defaultValue={of(name)} maxLength={200} className={INPUT} {...more} />
    </label>
  );
  return (
    // What was saved is what the fields start from again.
    <form key={JSON.stringify(c)} action={action} className="flex flex-col gap-5">
      <Card title="Компанийн мэдээлэл" note="Үнийн саналын толгойд хэвлэгдэнэ. Аль хэдийн илгээсэн санал өөрчлөгдөхгүй.">
        <div className="grid gap-3 sm:grid-cols-2">
          {field("name", "Компанийн нэр", { required: true })}
          {field("regNo", "Регистрийн дугаар", { inputMode: "numeric", maxLength: 20, placeholder: "7 оронтой" })}
          {field("phone", "Утас", { type: "tel", maxLength: 40 })}
          {field("email", "Холбоо барих имэйл", { type: "email" })}
          <div className="sm:col-span-2">{field("address", "Хаяг", { maxLength: 300 })}</div>
        </div>
      </Card>
      <Card title="Үнийн саналын тохиргоо">
        <label className={`${LABEL} sm:max-w-[240px]`}>
          Санал хүчинтэй байх хугацаа
          <select name="quoteDays" defaultValue={days} className={INPUT}>
            {[...new Set([...QUOTE_DAYS, days])].sort((a, b) => a - b).map((d) => (
              <option key={d} value={d}>
                {d} хоног
              </option>
            ))}
          </select>
          <span className="text-xs font-normal text-ink/65">Шинэ саналд эхлээд сонгогдоно. Санал бүрт өөрчилж болно.</span>
        </label>
        <label className={LABEL}>
          Нөхцөл
          <textarea name="terms" defaultValue={of("terms")} maxLength={1000} rows={3} placeholder="Жишээ нь: төлбөрийн нөхцөл, дансны дугаар" className={INPUT} />
          <span className="text-xs font-normal text-ink/65">Санал бүрийн доор хэвлэгдэнэ.</span>
        </label>
      </Card>
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" disabled={pending} className={primary}>
          {pending ? "Хадгалж байна…" : "Хадгалах"}
        </button>
        <p role={state?.error ? "alert" : "status"} className={`text-sm ${state?.error ? "text-warn" : "text-brand-strong"}`}>
          {state?.error ?? state?.done}
        </p>
      </div>
    </form>
  );
}
