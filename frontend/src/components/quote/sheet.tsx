// A price quote as the client gets it, on screen and on paper. The editor and a saved quote draw the same sheet.
import type { ReactNode } from "react";
import { FLAG_LABEL, unitLabel } from "@/lib/border";
import { formatCode, formatNatCode } from "@/lib/hs";
import type { Seller } from "@/lib/company";
import { mnt } from "@/lib/money";
import { sheetTotals, type Sheet } from "@/lib/quote";

const day = (d: string) => d.replaceAll("-", ".");

export function QuoteSheet({ seller, client, number, date, until, by, sheet, picker }: {
  /** What the sheet itself does not say yet. */
  seller: Seller;
  client: string;
  number: string;
  /** Days: "2026-12-22". */
  date: string;
  until: string;
  by: string;
  sheet: Sheet;
  /** Under a line's code, while the quote is being made. */
  picker?: (i: number) => ReactNode;
}) {
  const totals = sheetTotals(sheet);
  const from = sheet.seller ?? seller;
  const contact = [from.regNo && `Регистр: ${from.regNo}`, from.phone, from.email, from.address].filter(Boolean);
  return (
    <article aria-label="Үнийн санал" className="print-report flex flex-col gap-6 rounded-3xl border border-ink/10 bg-paper p-6 md:p-9">
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-ink/10 pb-5">
        <div>
          <p className="text-xl font-bold">{from.name}</p>
          {contact.length > 0 && <p className="max-w-[420px] text-xs leading-5 break-words text-ink/65">{contact.join(" · ")}</p>}
          {client && (
            <p className="mt-1 text-sm text-ink/70">
              Харилцагч: <span className="font-semibold text-ink">{client}</span>
            </p>
          )}
        </div>
        <dl className="grid grid-cols-[auto_auto] gap-x-4 gap-y-0.5 text-right text-sm">
          <dt className="col-span-2 text-base font-bold tracking-wide">ҮНИЙН САНАЛ</dt>
          <dt className="text-ink/65">Дугаар</dt>
          <dd className="tabular font-semibold">{number}</dd>
          <dt className="text-ink/65">Огноо</dt>
          <dd className="tabular">{day(date)}</dd>
          <dt className="text-ink/65">Хүчинтэй</dt>
          <dd className="tabular">{day(until)} хүртэл</dd>
        </dl>
      </header>

      <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Барааны хүснэгт">
        <table className="w-full min-w-[720px] text-left text-sm">
          <thead className="text-xs text-ink/65">
            <tr className="border-b border-ink/10">
              {["#", "Бараа", "БТКУС код"].map((h) => (
                <th key={h} scope="col" className="py-2 pr-3 font-medium">
                  {h}
                </th>
              ))}
              {["Гаалийн үнэ", "Гаалийн татвар", "НӨАТ", "Бусад татвар", "Нийт татвар"].map((h) => (
                <th key={h} scope="col" className="py-2 pr-3 text-right font-medium last:pr-0">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sheet.lines.map((l, i) => (
              <tr key={i} className="border-b border-ink/10 align-top last:border-b-0">
                <td className="tabular py-2.5 pr-3 text-ink/65">{i + 1}</td>
                <td className="py-2.5 pr-3">
                  <p className="font-medium">{l.name}</p>
                  <p className="text-xs text-ink/65">{[l.qty && `${l.qty} ${unitLabel(l.unit)}`, l.price && `× ${l.price} ${sheet.currency}`].filter(Boolean).join(" ")}</p>
                  {l.flags.length > 0 && (
                    <p className="mt-1 flex flex-wrap gap-1">
                      {l.flags.map((f) => (
                        <span key={f} className="rounded-full bg-ink/[0.06] px-2 py-0.5 text-[11px] font-semibold text-ink/75">
                          {FLAG_LABEL[f] ?? f}
                        </span>
                      ))}
                    </p>
                  )}
                </td>
                <td className="py-2.5 pr-3">
                  <span className="tabular font-semibold whitespace-nowrap">{l.nat ? formatNatCode(l.nat) : formatCode(l.code)}</span>
                  {l.check && <span className="mt-0.5 block text-[11px] text-warn">Мэдүүлэгч шалгана</span>}
                  {picker && <span className="print:hidden">{picker(i)}</span>}
                </td>
                {l.value != null ? (
                  <>
                    <td className="tabular py-2.5 pr-3 text-right">{mnt(l.value)}</td>
                    <td className="tabular py-2.5 pr-3 text-right">{mnt(l.duty ?? 0)}</td>
                    <td className="tabular py-2.5 pr-3 text-right">{mnt(l.vat ?? 0)}</td>
                    <td className="tabular py-2.5 pr-3 text-right">{(l.other ?? 0) >= 1 ? mnt(l.other!) : "–"}</td>
                    <td className="tabular py-2.5 text-right font-semibold">{l.total == null ? <span className="text-xs font-normal text-warn">{l.gap}</span> : mnt(l.total)}</td>
                  </>
                ) : (
                  <td colSpan={5} className="py-2.5 text-right text-xs text-warn">
                    {l.gap}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="flex flex-wrap items-end justify-between gap-6">
        <div className="max-w-[420px] text-xs leading-5 text-ink/65">
          <p>Татварыг {sheet.fxDate}-ны гаалийн ханш, gaali.mn-ийн хувь хэмжээгээр бодсон ойролцоо дүн. Эцсийн дүнг гаалийн мэдүүлгээр баталгаажуулна.</p>
          {sheet.saves >= 1 && <p className="mt-1 font-semibold text-brand">Гарал үүслийн гэрчилгээ ирүүлбэл {mnt(sheet.saves)} хэмнэнэ.</p>}
          {from.terms && <p className="mt-2 break-words whitespace-pre-wrap text-ink/80">{from.terms}</p>}
          {by && <p className="mt-3 text-ink/70">Бэлтгэсэн: {by}</p>}
        </div>
        <dl className="grid min-w-[min(280px,100%)] grid-cols-[1fr_auto] gap-x-6 gap-y-1.5 text-sm">
          <dt className="text-ink/70">Гаалийн үнэ (бараа, тээвэр)</dt>
          <dd className="tabular text-right">{mnt(totals.value)}</dd>
          <dt className="text-ink/70">Татвар</dt>
          <dd className="tabular text-right">{mnt(totals.taxes)}</dd>
          <dt className="text-ink/70">Үйлчилгээний хөлс</dt>
          <dd className="tabular text-right">{mnt(totals.fee)}</dd>
          <dt className="mt-1.5 border-t border-ink/15 pt-2 font-bold">Нийт (ойролцоо)</dt>
          <dd className="tabular mt-1.5 border-t border-ink/15 pt-2 text-right text-lg font-bold">{mnt(totals.grand)}</dd>
          {totals.missing > 0 && <dd className="col-span-2 text-right text-xs text-warn">{totals.missing} бараа тооцоонд ороогүй</dd>}
        </dl>
      </div>
    </article>
  );
}
