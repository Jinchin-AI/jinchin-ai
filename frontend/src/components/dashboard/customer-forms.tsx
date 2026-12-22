"use client";
// Registering a customer and changing what is known about one.

import Link from "next/link";
import { useActionState, useState, useTransition } from "react";
import { addCustomerAction, inviteCustomerAction, updateCustomerAction, type CustomerState } from "@/app/customers/actions";
import type { Customer } from "@/lib/server/customers-store";
import { when } from "@/lib/when";
import { InviteLink } from "../auth/user-admin";
import { primary, quiet } from "./parts";
import { INPUT } from "./shipment-forms";

const LABEL = "flex min-w-0 flex-col gap-1.5 text-sm font-medium";

type Firm = { id: string; name: string };

function Fields({ of, firms }: { of: Record<string, string | null | undefined>; /** When registering: the client companies there are. */ firms?: Firm[] }) {
  const [firm, setFirm] = useState(of.client ?? "");
  const field = (name: string, label: string, more: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <label className={LABEL}>
      {label}
      <input name={name} defaultValue={of[name] ?? ""} maxLength={200} className={INPUT} {...more} />
    </label>
  );
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {firms && firms.length > 0 && (
        <label className={`${LABEL} sm:col-span-2`}>
          Харилцагч компани
          {/* Made again with the last pick: React resets the form after each try. */}
          <select key={of.client ?? ""} name="client" defaultValue={of.client ?? ""} onChange={(e) => setFirm(e.target.value)} className={INPUT}>
            <option value="">Шинэ компани</option>
            {firms.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
          <span className="text-xs font-normal text-ink/65">Нэг компанийн хүмүүс ачаа, түүхээ хамт харна.</span>
        </label>
      )}
      {field("name", firm ? "Хүний нэр" : "Компани, эсвэл хүний нэр", { required: true })}
      {firms && field("email", "Имэйл (нэвтрэх хаяг)", { required: true, type: "email" })}
      {field("contact", "Холбоо барих хүн")}
      {field("phone", "Утас", { type: "tel", maxLength: 40 })}
      {field("regNo", "Регистрийн дугаар", { maxLength: 20 })}
      {field("address", "Хаяг", { maxLength: 300 })}
      <label className={`${LABEL} sm:col-span-2`}>
        Дотоод тэмдэглэл
        <textarea name="note" defaultValue={of.note ?? ""} maxLength={1000} rows={2} className={INPUT} />
        <span className="text-xs font-normal text-ink/65">Харилцагчид харагдахгүй.</span>
      </label>
    </div>
  );
}

const Said = ({ state }: { state: CustomerState }) => (
  <>
    {state?.error && (
      <p role="alert" className="text-sm text-warn">
        {state.error}
      </p>
    )}
    {state?.done && (
      <p role="status" className="text-sm text-brand">
        {state.done}
      </p>
    )}
  </>
);

function AddForm({ firms, onClose }: { firms: Firm[]; onClose: () => void }) {
  const [state, action, pending] = useActionState(addCustomerAction, undefined);
  if (state?.invite) {
    return (
      <div className="flex flex-col items-start gap-3">
        <Said state={state} />
        <InviteLink token={state.invite} />
        <div className="flex flex-wrap gap-2">
          <Link href={`/quotes/new?client=${state.id}`} className={primary}>
            Үнийн санал гаргах
          </Link>
          <Link href={`/customers/${state.id}`} className={quiet}>
            Харилцагчийг нээх
          </Link>
          <button type="button" onClick={onClose} className={quiet}>
            Хаах
          </button>
        </div>
      </div>
    );
  }
  return (
    <form action={action} className="flex flex-col gap-4">
      <Fields of={state?.typed ?? {}} firms={firms} />
      <Said state={state} />
      <div className="flex gap-2">
        <button type="submit" disabled={pending} className={primary}>
          {pending ? "Бүртгэж байна…" : "Бүртгэх"}
        </button>
        <button type="button" onClick={onClose} className={quiet}>
          Болих
        </button>
      </div>
    </form>
  );
}

export function EditCustomer({ c }: { c: Customer }) {
  const [state, action, pending] = useActionState(updateCustomerAction, undefined);
  return (
    <form action={action} className="flex flex-col items-start gap-4">
      <input type="hidden" name="id" value={c.id} />
      <div className="w-full">
        <Fields of={state?.typed ?? { ...c, email: undefined, id: undefined, active: undefined, joined: undefined } as Record<string, string | null | undefined>} />
      </div>
      <Said state={state} />
      <button type="submit" disabled={pending} className={primary}>
        Хадгалах
      </button>
    </form>
  );
}

export function InviteButton({ id }: { id: string }) {
  const [pending, start] = useTransition();
  const [out, setOut] = useState<CustomerState>();
  return (
    <div className="flex flex-col items-start gap-2">
      <button type="button" disabled={pending} onClick={() => start(async () => setOut(await inviteCustomerAction(id)))} className={quiet}>
        Нэвтрэх холбоос авах
      </button>
      <Said state={out} />
      {out?.invite && <InviteLink token={out.invite} />}
    </div>
  );
}

export type CustomerRow = Customer & { open: number; late: number; todo: number; quotes: number; last: string | null };

export function CustomerBoard({ rows, firms, now, adding }: { rows: CustomerRow[]; firms: Firm[]; now: number; adding: boolean }) {
  const [add, setAdd] = useState(adding);
  const [q, setQ] = useState("");
  const [only, setOnly] = useState<"todo" | "open" | null>(null);
  // Spaces and dashes in a phone number do not matter.
  const plain = (t: string) => t.toLowerCase().replace(/[\s()\-]/g, "");
  const words = plain(q);
  const found = rows.filter((c) => !words || [c.name, c.company, c.email, c.contact, c.phone, c.regNo].some((t) => t && plain(t).includes(words)));
  const is = { todo: (c: CustomerRow) => c.todo > 0, open: (c: CustomerRow) => c.open > 0 };
  const shown = only ? found.filter(is[only]) : found;
  return (
    <>
      {add ? (
        <section aria-labelledby="new" className="rounded-3xl border border-ink/10 bg-paper p-5 sm:p-6">
          <h2 id="new" className="mb-4 text-lg font-bold">
            Харилцагч бүртгэх
          </h2>
          <AddForm firms={firms} onClose={() => setAdd(false)} />
        </section>
      ) : (
        <button type="button" onClick={() => setAdd(true)} className={`${primary} self-start`}>
          Харилцагч бүртгэх
        </button>
      )}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <input value={q} onChange={(e) => setQ(e.target.value)} aria-label="Харилцагч хайх" placeholder="Нэр, утас, регистр, имэйл" className="w-full rounded-full border border-ink/20 bg-paper px-4 py-2 text-sm placeholder:text-ink/65 focus:border-brand focus:outline-2 focus:outline-brand/25 sm:w-72" />
        <div role="radiogroup" aria-label="Харилцагчийг шүүх" className="flex flex-wrap gap-1">
          {([[null, "Бүгд"], ["todo", "Хийх ажилтай"], ["open", "Нээлттэй ачаатай"]] as const).map(([id, label]) => (
            <button key={label} type="button" role="radio" aria-checked={only === id} onClick={() => setOnly(id)} className={`rounded-full px-3.5 py-1.5 text-sm focus-visible:outline-2 focus-visible:outline-brand ${only === id ? "bg-brand/10 font-semibold text-brand-strong" : "text-ink/70 hover:bg-ink/5"}`}>
              {label} <span className="tabular">{id ? found.filter(is[id]).length : found.length}</span>
            </button>
          ))}
        </div>
      </div>
      <p role="status" className="sr-only">
        {shown.length} харилцагч
      </p>
      <div className="overflow-hidden rounded-3xl border border-ink/10 bg-paper">
        {shown.length === 0 ? (
          <p className="px-5 py-8 text-sm text-ink/65">{rows.length === 0 ? "Харилцагч алга. Эхнийхээ бүртгэнэ үү." : "Тохирох харилцагч алга."}</p>
        ) : (
          <table aria-label="Харилцагчид" className="w-full text-left text-sm max-md:block">
            <thead className="text-xs text-ink/70 max-md:sr-only">
              <tr>
                {["Харилцагч", "Холбоо барих", "Нээлттэй ачаа", "Санал", "Сүүлийн ачаа"].map((h) => (
                  <th key={h} scope="col" className="px-3 py-2.5 font-medium whitespace-nowrap first:pl-5 last:pr-5">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-ink/10 border-t border-ink/10 max-md:block max-md:border-t-0">
              {shown.map((c) => (
                <tr key={c.id} className={`align-top max-md:flex max-md:flex-col max-md:gap-1 max-md:px-4 max-md:py-4 ${c.active ? "" : "bg-ink/[0.03]"}`}>
                  <th scope="row" className="px-3 py-3 font-normal first:pl-5 max-md:p-0 max-md:first:pl-0">
                    <Link href={`/customers/${c.id}`} className="text-[15px] font-semibold break-words underline-offset-4 hover:text-brand hover:underline focus-visible:outline-2 focus-visible:outline-brand">
                      {c.name}
                    </Link>
                    <span className="block text-[13px] text-ink/65">{[c.company !== c.name && c.company, c.regNo && `Рег. ${c.regNo}`, !c.active ? "эрх хаалттай" : !c.joined && "нэвтэрч үзээгүй"].filter(Boolean).join(" · ")}</span>
                  </th>
                  <td className="px-3 py-3 break-words max-md:p-0">
                    {c.contact && <span className="block">{c.contact}</span>}
                    <span className="block text-[13px] text-ink/70">{[c.phone, c.email].filter(Boolean).join(" · ")}</span>
                  </td>
                  <td className="px-3 py-3 max-md:p-0">
                    <span className="tabular">{c.open}</span>
                    <span className="md:hidden"> нээлттэй ачаа</span>
                    {c.late > 0 && <span className="block text-[13px] font-semibold text-warn">{c.late} хугацаа хэтэрсэн</span>}
                  </td>
                  <td className="tabular px-3 py-3 max-md:hidden">{c.quotes}</td>
                  <td className="tabular px-3 py-3 whitespace-nowrap text-ink/65 last:pr-5 max-md:hidden">{c.last ? when(c.last, now) : "–"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
