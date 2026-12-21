"use client";

import { useState } from "react";
import { classifyChunked, errorText, type ClassifyResult } from "@/lib/api";
import { FLAG_LABEL, unitLabel } from "@/lib/border";
import { rowCosts, sumCosts, type CostSettings, type RowCost } from "@/lib/cost";
import { CURRENCIES } from "@/lib/fx";
import { formatCode, formatNatCode } from "@/lib/hs";
import { mnt } from "@/lib/money";
import { COUNTRY_OPTIONS } from "@/lib/origin";
import { emptyLine, filled, lineInfo, quoteNumber, quoteTotals, validUntil, ymd, type QuoteLine } from "@/lib/quote";
import { ROLE_INFO } from "@/lib/roles";
import { codeFlags, declQuantity, newRow, pickNat, type Row } from "@/lib/rows";
import { useFx } from "./cost-fields";
import { AlertIcon } from "./icons";
import { NatPicker } from "./invoice/row-parts";
import { useMe } from "./use-me";

const INPUT =
  "w-full min-w-0 rounded-xl border border-ink/20 bg-paper px-3 py-2 text-[15px] placeholder:text-ink/40 focus:border-brand focus:outline-2 focus:outline-brand/25";
const LABEL = "flex flex-col gap-1.5 text-xs font-medium text-ink/70";
const key = (name: string) => name.trim().toLowerCase();

/** Duty, VAT and everything else for one row, MNT. */
function split(c: RowCost) {
  if (c.state !== "done") return null;
  const sum = (kinds: string[]) => c.cost.taxes.filter((t) => kinds.includes(t.kind)).reduce((s, t) => s + (t.amount ?? 0), 0);
  return { value: c.cost.value, duty: sum(["duty"]), vat: sum(["vat"]), other: sum(["excise", "luxury", "fuel"]), total: c.cost.total };
}

/** Why a row has no taxes yet, in a few words. */
function gap(c: RowCost): string {
  if (c.state === "code") return "8 оронтой код сонгоно уу";
  if (c.state === "rates") return "gaali.mn-д татварын хувь алга";
  if (c.state === "value") return "Тоо, үнэ дутуу";
  return "Тоо хэмжээ дутуу";
}

export function Quote() {
  const me = useMe();
  const fx = useFx();
  const [client, setClient] = useState("");
  const [lines, setLines] = useState<QuoteLine[]>(() => [1, 2, 3].map(emptyLine));
  const [currency, setCurrency] = useState("USD");
  const [freight, setFreight] = useState("");
  const [fee, setFee] = useState("");
  const [certificate, setCertificate] = useState(false);
  const [days, setDays] = useState(7);
  /** The AI's answer per product name; prices and quantities never go to the AI. */
  const [results, setResults] = useState<Record<string, ClassifyResult>>({});
  /** 8-digit codes picked by hand, per product name. */
  const [picks, setPicks] = useState<Record<string, string>>({});
  const [meta, setMeta] = useState<{ number: string; date: Date } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const named = filled(lines);
  const todo = [...new Set(named.map((l) => l.name.trim()).filter((n) => !results[key(n)]))];
  // Rows are rebuilt from the current lines, so a changed price or quantity is counted at once.
  const quoted: { line: QuoteLine; row: Row }[] = named.flatMap((l) => {
    const r = results[key(l.name)];
    if (!r) return [];
    // On a quote the quantity is typed in the code's declaration unit (pieces for cars, kg for cement).
    const row = { ...newRow(r, { source: l.name.trim(), line: lineInfo(l) }), declQty: l.qty.trim() || undefined };
    const pick = picks[key(l.name)];
    return [{ line: l, row: pick ? pickNat(row, pick) : row }];
  });
  const settings: CostSettings = { currency, fx: null, origin: null, certificate, freight };
  // Only once there is something to quote: the tax engine reads today's date, which a prebuilt page must not.
  const costs = quoted.length > 0 && meta ? rowCosts(quoted.map((q) => q.row), settings, fx.rates, meta.date) : [];
  const total = sumCosts(costs);
  const totals = quoteTotals(total, fee);

  const setLine = (id: number, patch: Partial<QuoteLine>) => setLines((ls) => ls.map((l) => (l.id === id ? { ...l, ...patch } : l)));

  async function calculate() {
    if (todo.length === 0) return;
    setBusy(true);
    setError(null);
    try {
      const out = await classifyChunked(todo);
      setResults((prev) => ({ ...prev, ...Object.fromEntries(out.map((r, i) => [key(todo[i]), r])) }));
      setMeta((m) => m ?? { number: quoteNumber(new Date()), date: new Date() });
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  function reset() {
    setClient("");
    setLines([1, 2, 3].map(emptyLine));
    setResults({});
    setPicks({});
    setMeta(null);
    setFee("");
    setFreight("");
  }

  return (
    <div className="flex w-full max-w-[1040px] flex-col gap-5">
      <div className="flex flex-col gap-1 text-center print:hidden">
        <h1 className="text-[32px] font-bold">Үнийн санал</h1>
        <p className="mx-auto max-w-[620px] text-[15px] text-ink/70">
          Харилцагчийн барааны татвар, импортын нийт өртгийг тооцож, үнийн санал хэвлэнэ. AI-д зөвхөн барааны нэр очно, үнэ энэ браузерээс гарахгүй.
        </p>
      </div>

      <section aria-label="Барааны мэдээлэл" className="flex flex-col gap-5 rounded-3xl bg-ink/[0.03] p-5 md:p-6 print:hidden">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.4fr)_7rem_minmax(0,1fr)_minmax(0,1fr)_8rem]">
          <label className={LABEL}>
            Харилцагч
            <input value={client} onChange={(e) => setClient(e.target.value)} placeholder="Компани эсвэл хүний нэр" className={INPUT} />
          </label>
          <label className={LABEL}>
            Валют
            <select value={currency} onChange={(e) => setCurrency(e.target.value)} className={INPUT}>
              {CURRENCIES.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
          <label className={LABEL}>
            Тээвэр, даатгал ({currency})
            <input value={freight} onChange={(e) => setFreight(e.target.value)} inputMode="decimal" placeholder="Хил хүртэл" className={INPUT} />
          </label>
          <label className={LABEL}>
            Үйлчилгээний хөлс (₮)
            <input value={fee} onChange={(e) => setFee(e.target.value)} inputMode="decimal" placeholder="0" className={INPUT} />
          </label>
          <label className={LABEL}>
            Хүчинтэй
            <select value={days} onChange={(e) => setDays(Number(e.target.value))} className={INPUT}>
              {[3, 7, 14, 30].map((d) => (
                <option key={d} value={d}>
                  {d} хоног
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="flex flex-col gap-2">
          <div aria-hidden className="hidden grid-cols-[minmax(0,1fr)_6rem_8rem_11rem_2rem] gap-2 px-1 text-xs text-ink/60 md:grid">
            <span>Бараа</span>
            <span>Тоо (мэдүүлгийн нэгж)</span>
            <span>Нэгж үнэ ({currency})</span>
            <span>Гарал үүсэл</span>
            <span />
          </div>
          {lines.map((l, n) => (
            <div key={l.id} className="grid grid-cols-2 gap-2 rounded-2xl bg-paper p-2 md:grid-cols-[minmax(0,1fr)_6rem_8rem_11rem_2rem] md:bg-transparent md:p-0">
              <input
                aria-label={`${n + 1}-р бараа`}
                value={l.name}
                onChange={(e) => setLine(l.id, { name: e.target.value })}
                placeholder={n === 0 ? "ж: Men's cotton knit T-shirt" : "Барааны нэр"}
                className={`${INPUT} col-span-2 md:col-span-1`}
              />
              <input aria-label={`${n + 1}-р барааны тоо`} value={l.qty} onChange={(e) => setLine(l.id, { qty: e.target.value })} inputMode="decimal" placeholder="Тоо" className={INPUT} />
              <input aria-label={`${n + 1}-р барааны нэгж үнэ`} value={l.price} onChange={(e) => setLine(l.id, { price: e.target.value })} inputMode="decimal" placeholder="Үнэ" className={INPUT} />
              <select aria-label={`${n + 1}-р барааны гарал үүсэл`} value={l.origin} onChange={(e) => setLine(l.id, { origin: e.target.value })} className={INPUT}>
                <option value="">Тодорхойгүй</option>
                {COUNTRY_OPTIONS.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                aria-label={`${n + 1}-р барааг хасах`}
                onClick={() => setLines((ls) => (ls.length > 1 ? ls.filter((x) => x.id !== l.id) : [emptyLine(l.id + 1)]))}
                className="justify-self-end rounded-full px-2 text-lg text-ink/45 hover:text-warn"
              >
                ×
              </button>
            </div>
          ))}
          <button
            type="button"
            onClick={() => setLines((ls) => [...ls, emptyLine(Math.max(0, ...ls.map((x) => x.id)) + 1)])}
            className="self-start rounded-full px-1 text-sm font-semibold text-brand underline-offset-4 hover:underline"
          >
            + Бараа нэмэх
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={certificate} onChange={(e) => setCertificate(e.target.checked)} className="size-4 accent-[var(--brand)]" />
            Гарал үүслийн гэрчилгээтэй
          </label>
          {error && (
            <p role="alert" className="flex items-center gap-1.5 text-sm text-warn">
              <AlertIcon className="size-4" /> {error}
            </p>
          )}
          <button
            type="button"
            onClick={calculate}
            disabled={busy || todo.length === 0}
            className="ml-auto rounded-full bg-brand px-6 py-2.5 text-sm font-semibold text-on-brand hover:bg-brand-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:cursor-not-allowed disabled:opacity-50"
          >
            {busy ? "Код олж байна…" : quoted.length > 0 && todo.length > 0 ? `Шинэ ${todo.length} барааг тооцох` : "Тооцох"}
          </button>
        </div>
      </section>

      {quoted.length > 0 && meta && (
        <>
          <article aria-label="Үнийн санал" className="print-report flex flex-col gap-6 rounded-3xl border border-ink/10 bg-paper p-6 md:p-9">
            <header className="flex flex-wrap items-start justify-between gap-4 border-b border-ink/10 pb-5">
              <div>
                <p className="text-xl font-bold">{me?.companyName ?? ""}</p>
                {client.trim() && <p className="mt-1 text-sm text-ink/70">Харилцагч: <span className="font-semibold text-ink">{client.trim()}</span></p>}
              </div>
              <dl className="grid grid-cols-[auto_auto] gap-x-4 gap-y-0.5 text-right text-sm">
                <dt className="col-span-2 text-base font-bold tracking-wide">ҮНИЙН САНАЛ</dt>
                <dt className="text-ink/60">Дугаар</dt>
                <dd className="tabular font-semibold">{meta.number}</dd>
                <dt className="text-ink/60">Огноо</dt>
                <dd className="tabular">{ymd(meta.date)}</dd>
                <dt className="text-ink/60">Хүчинтэй</dt>
                <dd className="tabular">{ymd(validUntil(meta.date, days))} хүртэл</dd>
              </dl>
            </header>

            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-left text-sm">
                <thead className="text-xs text-ink/60">
                  <tr className="border-b border-ink/10">
                    <th scope="col" className="py-2 pr-3 font-medium">#</th>
                    <th scope="col" className="py-2 pr-3 font-medium">Бараа</th>
                    <th scope="col" className="py-2 pr-3 font-medium">БТКУС код</th>
                    <th scope="col" className="py-2 pr-3 text-right font-medium">Гаалийн үнэ</th>
                    <th scope="col" className="py-2 pr-3 text-right font-medium">Гаалийн татвар</th>
                    <th scope="col" className="py-2 pr-3 text-right font-medium">НӨАТ</th>
                    <th scope="col" className="py-2 pr-3 text-right font-medium">Бусад татвар</th>
                    <th scope="col" className="py-2 text-right font-medium">Нийт татвар</th>
                  </tr>
                </thead>
                <tbody>
                  {quoted.map(({ line, row }, i) => {
                    const c = costs[i];
                    const s = split(c);
                    const flags = codeFlags(row.result, row.code, row.nat);
                    return (
                      <tr key={line.id} className="border-b border-ink/10 align-top last:border-b-0">
                        <td className="tabular py-2.5 pr-3 text-ink/55">{i + 1}</td>
                        <td className="py-2.5 pr-3">
                          <p className="font-medium">{line.name.trim()}</p>
                          <p className="text-xs text-ink/60">
                            {[line.qty && `${line.qty} ${unitLabel(declQuantity(row).unit)}`, line.price && `× ${line.price} ${currency}`].filter(Boolean).join(" ")}
                          </p>
                          {flags.length > 0 && (
                            <p className="mt-1 flex flex-wrap gap-1">
                              {flags.map((f) => (
                                <span key={f} className="rounded-full bg-ink/[0.06] px-2 py-0.5 text-[11px] font-semibold text-ink/75">
                                  {FLAG_LABEL[f]}
                                </span>
                              ))}
                            </p>
                          )}
                        </td>
                        <td className="py-2.5 pr-3">
                          <span className="tabular font-semibold whitespace-nowrap">{row.nat ? formatNatCode(row.nat) : formatCode(row.code)}</span>
                          {row.state === "check" && <span className="mt-0.5 block text-[11px] text-warn">Мэдүүлэгч шалгана</span>}
                          <span className="print:hidden">
                            <NatPicker r={row} i={i} onNat={(code) => setPicks((p) => ({ ...p, [key(line.name)]: code }))} />
                          </span>
                        </td>
                        {s ? (
                          <>
                            <td className="tabular py-2.5 pr-3 text-right">{mnt(s.value)}</td>
                            <td className="tabular py-2.5 pr-3 text-right">{mnt(s.duty)}</td>
                            <td className="tabular py-2.5 pr-3 text-right">{mnt(s.vat)}</td>
                            <td className="tabular py-2.5 pr-3 text-right">{s.other >= 1 ? mnt(s.other) : "–"}</td>
                            <td className="tabular py-2.5 text-right font-semibold">{s.total == null ? "–" : mnt(s.total)}</td>
                          </>
                        ) : (
                          <td colSpan={5} className="py-2.5 text-right text-xs text-warn">
                            {gap(c)}
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="flex flex-wrap items-end justify-between gap-6">
              <div className="max-w-[420px] text-xs leading-5 text-ink/60">
                <p>
                  Татварыг {fx.date}-ны гаалийн ханш, gaali.mn-ийн хувь хэмжээгээр бодсон ойролцоо дүн. Эцсийн дүнг гаалийн мэдүүлгээр
                  баталгаажуулна.
                </p>
                {total.saves >= 1 && (
                  <p className="mt-1 font-semibold text-brand">Гарал үүслийн гэрчилгээ ирүүлбэл {mnt(total.saves)} хэмнэнэ.</p>
                )}
                {me && (
                  <p className="mt-3 text-ink/70">
                    Бэлтгэсэн: {me.name}, {ROLE_INFO[me.role].label}
                  </p>
                )}
              </div>
              <dl className="grid min-w-[280px] grid-cols-[1fr_auto] gap-x-6 gap-y-1.5 text-sm">
                <dt className="text-ink/70">Гаалийн үнэ (бараа, тээвэр)</dt>
                <dd className="tabular text-right">{mnt(totals.value)}</dd>
                <dt className="text-ink/70">Татвар</dt>
                <dd className="tabular text-right">{mnt(totals.taxes)}</dd>
                <dt className="text-ink/70">Үйлчилгээний хөлс</dt>
                <dd className="tabular text-right">{mnt(totals.fee)}</dd>
                <dt className="mt-1.5 border-t border-ink/15 pt-2 font-bold">Нийт (ойролцоо)</dt>
                <dd className="tabular mt-1.5 border-t border-ink/15 pt-2 text-right text-lg font-bold">{mnt(totals.grand)}</dd>
                {total.missing > 0 && <dd className="col-span-2 text-right text-xs text-warn">{total.missing} бараа тооцоонд ороогүй</dd>}
              </dl>
            </div>
          </article>

          <div className="flex flex-wrap justify-end gap-2 print:hidden">
            <button type="button" onClick={reset} className="rounded-full border border-ink/20 px-5 py-2.5 text-sm font-semibold hover:bg-ink/5">
              Шинэ үнийн санал
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="rounded-full bg-brand px-6 py-2.5 text-sm font-semibold text-on-brand hover:bg-brand-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
            >
              Хэвлэх, PDF
            </button>
          </div>
        </>
      )}
    </div>
  );
}
