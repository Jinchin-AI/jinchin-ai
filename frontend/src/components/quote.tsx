"use client";
// Makes a quote, or goes on with a saved draft. Taxes are calculated here, in the browser; only product names go to the AI.

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { removeAction, saveQuoteAction } from "@/app/quotes/actions";
import { classifyChunked, errorText, type ClassifyResult } from "@/lib/api";
import { rowCosts, sumCosts, type CostSettings, type RowCost } from "@/lib/cost";
import { QUOTE_DAYS, type Company } from "@/lib/company";
import { newId } from "@/lib/decisions";
import { addDays } from "@/lib/due";
import { CURRENCIES, savedFx } from "@/lib/fx";
import { COUNTRY_OPTIONS } from "@/lib/origin";
import { emptyLine, feeOf, filled, keyOf, lineInfo, quoteNumber, slim, type QuoteDetail, type QuoteLine, type Sheet, type SheetLine } from "@/lib/quote";
import { ROLE_INFO } from "@/lib/roles";
import { codeFlags, declQuantity, newRow, pickNat, type Row } from "@/lib/rows";
import type { SessionUser } from "@/lib/server/auth";
import { ubDay } from "@/lib/when";
import { useTodayFx } from "./cost-fields";
import { primary, quiet } from "./dashboard/parts";
import { AlertIcon } from "./icons";
import { NatPicker } from "./invoice/row-parts";
import { QuoteSheet } from "./quote/sheet";

const INPUT =
  "w-full min-w-0 rounded-xl border border-ink/20 bg-paper px-3 py-2 text-[15px] placeholder:text-ink/65 focus:border-brand focus:outline-2 focus:outline-brand/25";
const LABEL = "flex min-w-0 flex-col gap-1.5 text-xs font-medium text-ink/70";

/** Duty, VAT and everything else for one row, MNT. */
function split(c: RowCost) {
  if (c.state !== "done") return { value: null, duty: null, vat: null, other: null, total: null };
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

type Props = { me: SessionUser; company: Company; clients: { id: string; name: string }[]; now: number; /** Chosen before coming here. */ clientId?: string; quote?: QuoteDetail; /** Lines and settings of a quote this one is a copy of. */ copy?: QuoteDetail };

/** Next keeps a page that was left, so a new quote starts from nothing again once it is saved. */
export function Quote(props: Props) {
  const [n, setN] = useState(0);
  return <Editor key={n} {...props} onSaved={() => setN(n + 1)} />;
}

function Editor({ me, company, clients, now, clientId, quote, copy, onSaved }: Props & { onSaved: () => void }) {
  const router = useRouter();
  const day = useTodayFx();
  const fx = day ?? savedFx;
  const from = quote ?? copy;
  const today = ubDay(now);
  const [id] = useState(() => quote?.id ?? newId());
  const [number, setNumber] = useState(quote?.number ?? null);
  const [version, setVersion] = useState(quote?.updatedAt ?? null);
  const known = (c?: string | null) => (c && clients.some((x) => x.id === c) ? c : "");
  const [who, setWho] = useState(known(from?.clientId ?? clientId));
  const [client, setClient] = useState(from && !known(from.clientId) ? from.clientName : "");
  const [lines, setLines] = useState<QuoteLine[]>(() => from?.input.lines ?? [1, 2, 3].map(emptyLine));
  const [currency, setCurrency] = useState(from?.input.currency ?? "USD");
  const [freight, setFreight] = useState(from?.input.freight ?? "");
  const [fee, setFee] = useState(from?.input.fee ?? "");
  const [certificate, setCertificate] = useState(from?.input.certificate ?? false);
  const [days, setDays] = useState(from?.days ?? company.quoteDays);
  /** The AI's answer per product name; prices and quantities never go to the AI. */
  const [results, setResults] = useState<Record<string, ClassifyResult>>(from?.input.results ?? {});
  /** 8-digit codes picked by hand, per product name. */
  const [picks, setPicks] = useState<Record<string, string>>(from?.input.picks ?? {});
  const [busy, setBusy] = useState<"codes" | "save" | "send" | "remove" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const named = filled(lines);
  const todo = [...new Set(named.map((l) => l.name.trim()).filter((n) => !results[keyOf(n)]))];
  // Rows are rebuilt from the current lines, so a changed price or quantity is counted at once.
  const quoted: { line: QuoteLine; row: Row }[] = named.flatMap((l) => {
    const r = results[keyOf(l.name)];
    if (!r) return [];
    // On a quote the quantity is typed in the code's declaration unit (pieces for cars, kg for cement).
    const row = { ...newRow(r, { source: l.name.trim(), line: lineInfo(l) }), declQty: l.qty.trim() || undefined };
    const pick = picks[keyOf(l.name)];
    return [{ line: l, row: pick ? pickNat(row, pick) : row }];
  });
  const settings: CostSettings = { currency, fx: null, origin: null, certificate, freight };
  const costs = quoted.length > 0 ? rowCosts(quoted.map((q) => q.row), settings, fx.rates, new Date(now)) : [];
  const sheet: Sheet = {
    lines: quoted.map(({ line, row }, i): SheetLine => {
      const s = split(costs[i]);
      return { name: line.name.trim(), qty: line.qty.trim(), unit: declQuantity(row).unit, price: line.price.trim(), code: row.code, nat: row.nat, check: row.state === "check", flags: codeFlags(row.result, row.code, row.nat), ...s, gap: s.total == null ? gap(costs[i]) : null };
    }),
    currency,
    fee: feeOf(fee),
    saves: sumCosts(costs).saves,
    fxDate: fx.date,
  };
  const clientName = clients.find((c) => c.id === who)?.name ?? client.trim();
  const ready = quoted.length > 0 && quoted.length === named.length && sheet.lines.every((l) => l.total != null);

  const setLine = (id: number, patch: Partial<QuoteLine>) => setLines((ls) => ls.map((l) => (l.id === id ? { ...l, ...patch } : l)));

  async function calculate() {
    if (todo.length === 0) return;
    setBusy("codes");
    setError(null);
    try {
      const out = await classifyChunked(todo);
      setResults((prev) => ({ ...prev, ...Object.fromEntries(out.map((r, i) => [keyOf(todo[i]), r])) }));
      setNumber((n) => n ?? quoteNumber(new Date()));
    } catch (e) {
      setError(errorText(e));
    }
    setBusy(null);
  }

  async function save(send: boolean) {
    setBusy(send ? "send" : "save");
    setError(null);
    setDone(null);
    const no = number ?? quoteNumber(new Date());
    setNumber(no);
    const kept = Object.fromEntries(named.flatMap((l) => (results[keyOf(l.name)] ? [[keyOf(l.name), slim(results[keyOf(l.name)])]] : [])));
    try {
      const out = await saveQuoteAction({ id, number: no, version, clientId: who || null, clientName: client.trim(), days, input: { lines, currency, freight, fee, certificate, results: kept, picks }, sheet }, send);
      const saved = out.saved ?? (out.error === undefined ? out : null);
      if (saved?.version) setVersion(saved.version);
      if (out.error !== undefined) setError(out.error);
      else if (!quote) {
        router.push(`/quotes/${out.id}`);
        onSaved();
        return;
      } else setDone("Хадгаллаа.");
    } catch {
      setError("Сервертэй холбогдож чадсангүй. Дахин оролдоно уу.");
    }
    setBusy(null);
  }

  async function remove() {
    setBusy("remove");
    setError(null);
    const out = await removeAction(id).catch(() => ({ error: "Сервертэй холбогдож чадсангүй. Дахин оролдоно уу." }));
    if (!out.error) return router.push("/quotes");
    setError(out.error);
    setBusy(null);
  }

  return (
    <div className="flex w-full max-w-[1040px] flex-col gap-5">
      <div className="flex flex-col gap-1 print:hidden">
        <Link href="/quotes" className="self-start text-sm font-semibold text-brand underline-offset-4 hover:underline">
          ← Үнийн санал
        </Link>
        <h1 className="mt-2 text-[30px] leading-tight font-bold tracking-[-0.02em]">{quote ? `Ноорог ${quote.number}` : "Шинэ үнийн санал"}</h1>
        <p className="max-w-[720px] text-[15px] text-ink/70">
          Татвар, импортын нийт өртгийг тооцоолно. AI-д зөвхөн барааны нэр очно. Хадгалсан саналын үнэ компанийн мэдээллийн санд үлдэнэ, харилцагчийн эрхээр харагдахгүй.
        </p>
      </div>

      <section aria-label="Барааны мэдээлэл" className="flex flex-col gap-5 rounded-3xl bg-ink/[0.03] p-5 md:p-6 print:hidden">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.4fr)_7rem_minmax(0,1fr)_minmax(0,1fr)_8rem]">
          <div className="flex min-w-0 flex-col gap-1.5">
            <label className={LABEL}>
              Харилцагч
              <select value={who} onChange={(e) => setWho(e.target.value)} className={INPUT}>
                <option value="">Бүртгэлгүй харилцагч</option>
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            {!who && <input aria-label="Бүртгэлгүй харилцагчийн нэр" value={client} maxLength={200} onChange={(e) => setClient(e.target.value)} placeholder="Компани эсвэл хүний нэр" className={INPUT} />}
          </div>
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
              {[...new Set([...QUOTE_DAYS, days])].sort((a, b) => a - b).map((d) => (
                <option key={d} value={d}>
                  {d} хоног
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="flex flex-col gap-2">
          <div aria-hidden className="hidden grid-cols-[minmax(0,1fr)_6rem_8rem_11rem_2rem] gap-2 px-1 text-xs text-ink/65 md:grid">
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
                className="justify-self-end rounded-full px-2 text-lg text-ink/65 hover:text-warn"
              >
                ×
              </button>
            </div>
          ))}
          <button
            type="button"
            onClick={() => setLines((ls) => [...ls, emptyLine(Math.max(0, ...ls.map((x) => x.id)) + 1)])}
            className="self-start rounded-full px-1 text-sm font-semibold text-brand-strong underline-offset-4 hover:underline"
          >
            + Бараа нэмэх
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={certificate} onChange={(e) => setCertificate(e.target.checked)} className="size-4 accent-[var(--brand)]" />
            Гарал үүслийн гэрчилгээтэй
          </label>
          <button
            type="button"
            onClick={calculate}
            disabled={!!busy || todo.length === 0}
            className="ml-auto rounded-full bg-brand px-6 py-2.5 text-sm font-semibold text-on-brand hover:bg-brand-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:cursor-not-allowed disabled:opacity-50"
          >
            {busy === "codes" ? "Код олж байна…" : quoted.length > 0 && todo.length > 0 ? `Шинэ ${todo.length} барааг тооцох` : "Тооцох"}
          </button>
        </div>
      </section>

      {quoted.length > 0 && number && (
        <QuoteSheet
          seller={company}
          client={clientName}
          number={number}
          date={today}
          until={addDays(today, days)}
          by={`${me.name}, ${ROLE_INFO[me.role].label}`}
          sheet={sheet}
          picker={(i) => <NatPicker r={quoted[i].row} i={i} onNat={(code) => setPicks((p) => ({ ...p, [keyOf(quoted[i].line.name)]: code }))} />}
        />
      )}

      <div className="flex flex-col items-end gap-2 print:hidden">
        {error && (
          <p role="alert" className="flex items-center gap-1.5 text-sm text-warn">
            <AlertIcon className="size-4 shrink-0" /> {error}
          </p>
        )}
        <p role="status" className="text-sm text-brand empty:hidden">
          {done}
        </p>
        <div className="flex flex-wrap justify-end gap-2">
          {quote && (
            <button type="button" onClick={remove} disabled={!!busy} className={quiet}>
              Ноорог устгах
            </button>
          )}
          {ready && (
            <button type="button" onClick={() => window.print()} className={quiet}>
              Хэвлэх, PDF
            </button>
          )}
          <button type="button" onClick={() => save(false)} disabled={!!busy || named.length === 0} className={quiet}>
            {busy === "save" ? "Хадгалж байна…" : "Ноорог хадгалах"}
          </button>
          <button type="button" onClick={() => save(true)} disabled={!!busy || !ready || !clientName || !day} className={primary}>
            {busy === "send" ? "Хадгалж байна…" : !day ? "Ханш ачаалж байна…" : "Илгээсэн гэж тэмдэглэх"}
          </button>
        </div>
        <p className="max-w-[560px] text-right text-[13px] text-ink/65">Систем саналыг өөрөө илгээхгүй: хэвлээд, эсвэл PDF-ээр харилцагчдаа өгнө үү. Тэмдэглэсний дараа дүн өөрчлөгдөхгүй.</p>
      </div>
    </div>
  );
}
