import { useEffect, useState } from "react";
import { flushSync } from "react-dom";
import { FLAG_LABEL } from "@/lib/border";
import { answersOf } from "@/lib/clarify";
import { rateLabels, rowOrigin, sumCosts, TAX_NAME, type CostSettings, type RowCost, type TaxKind } from "@/lib/cost";
import { decidedBy } from "@/lib/declaration";
import { narrowNats } from "@/lib/details";
import type { Fx } from "@/lib/fx";
import { formatCode, formatNatCode } from "@/lib/hs";
import { mnt, parseAmount } from "@/lib/money";
import { countryName } from "@/lib/origin";
import { codeFlags, codeName, declQuantity, natsFor, needsNat, STATE_LABEL, type Row } from "@/lib/rows";
import { isoDay, TARIFF_DATE } from "@/lib/tariff";
import { dealText, LedgerLine } from "../cost-ledger";
import { stepText } from "./row-parts";

type Props = { source: string; rows: Row[]; costs: RowCost[]; settings: CostSettings; fx: Fx; /** Who checks a row that was handed on. */ checker?: string };

/** The pages a client gets. They exist only while the browser prints, in place of the site. */
export function Report(props: Props) {
  const { source } = props;
  const [printing, setPrinting] = useState(false);
  useEffect(() => {
    let title = "";
    const start = () => {
      title = document.title;
      document.title = `${source.replace(/\.[^.]+$/, "")} - тайлан`; // the PDF's file name
      flushSync(() => setPrinting(true));
    };
    const end = () => {
      document.title = title;
      setPrinting(false);
    };
    window.addEventListener("beforeprint", start);
    window.addEventListener("afterprint", end);
    return () => {
      window.removeEventListener("beforeprint", start);
      window.removeEventListener("afterprint", end);
    };
  }, [source]);
  return printing ? <Pages {...props} /> : null;
}

/** What still has to be known to settle a line: the AI's question, or the facts its 8-digit codes differ by. */
function toAsk(r: Row): string {
  if (r.state === "ready") return "";
  if (r.result.clarifying_question && !r.edited) return r.result.clarifying_question;
  return needsNat(r) ? narrowNats(r.result.description, natsFor(r.result, r.code)).missing.join(", ") : "";
}

const codeText = (r: Row) => (r.nat ? formatNatCode(r.nat) : formatCode(r.code));

function Pages({ source, rows, costs, settings, fx, checker = STATE_LABEL.senior }: Props) {
  const stateOf = (r: Row) => (r.state === "senior" ? checker : STATE_LABEL[r.state]);
  const sum = sumCosts(costs);
  const model = rows.find((r) => r.result.model)?.result;
  const kinds = (Object.keys(sum.taxes) as TaxKind[]).filter((k) => sum.taxes[k] > 0);
  const ready = rows.filter((r) => r.state === "ready").length;
  const origins = rows.map((r) => {
    const code = rowOrigin(r, settings.origin);
    return code ? countryName(code) : (r.line?.origin ?? "");
  });
  const fxRate = settings.fx ?? fx.rates[settings.currency ?? ""]?.toLocaleString("en-US");
  return (
    <article className="print-report text-[12px] leading-[1.45]">
      <header className="flex items-end justify-between gap-6 border-b-2 border-ink pb-3">
        <div>
          <h1 className="text-[20px] font-bold">Барааны БТКУС кодын тайлан</h1>
          <p className="mt-1">
            {source} · {isoDay(new Date())} · {rows.length} бараа: {ready} бэлэн{ready < rows.length && `, ${rows.length - ready} шалгах`}
          </p>
        </div>
        <p className="shrink-0 font-bold">Жинчин AI</p>
      </header>

      {sum.counted > 0 && (
        <section className="mt-4 max-w-[440px] break-inside-avoid">
          <h2 className="mb-1.5 text-[14px] font-bold">Татвар, импортын өртөг{sum.missing > 0 && ` (${sum.missing} бараа ороогүй)`}</h2>
          <dl className="flex flex-col gap-1">
            <LedgerLine name="Гаалийн үнэ" amount={sum.value} />
            {kinds.map((k) => (
              <LedgerLine key={k} name={TAX_NAME[k]} amount={sum.taxes[k]} />
            ))}
            <LedgerLine name="Нийт татвар" amount={sum.total} strong />
            <LedgerLine name="Импортын нийт өртөг" amount={sum.landed} strong />
          </dl>
          <p className="mt-1.5 text-[11px]">
            1 {settings.currency} = {fxRate}₮{settings.fx == null && ` (гаалийн ханш, ${fx.date})`}.
            {!!parseAmount(settings.freight) && ` Гаалийн үнэд тээвэр, даатгалын ${settings.freight} ${settings.currency} орсон.`}
            {sum.saves > 0 && ` Гарал үүслийн гэрчилгээ бүрдүүлбэл ${mnt(sum.saves)} хэмнэх боломжтой.`}
            {sum.saved > 0 && ` Гарал үүслийн гэрчилгээгээр ${mnt(sum.saved)} хэмнэлээ.`}
          </p>
        </section>
      )}

      <table className="mt-5 w-full border-collapse text-left [&_td]:py-1 [&_td]:align-top [&_th]:pb-1 [&_th]:align-bottom [&_:is(td,th):not(:last-child)]:pr-3">
        <thead>
          <tr className="border-b border-ink">
            <th>№</th>
            <th>Бараа</th>
            <th>БТКУС код</th>
            {origins.some(Boolean) && <th>Гарал үүсэл</th>}
            {sum.counted > 0 && (
              <>
                <th className="text-right">Гаалийн үнэ</th>
                <th className="text-right">Татвар</th>
              </>
            )}
            <th>Төлөв</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => {
            const c = costs[i];
            return (
              <tr key={i} className="break-inside-avoid border-b border-ink/25">
                <td className="tabular">{i + 1}</td>
                <td>{r.source}</td>
                <td className="tabular font-bold whitespace-nowrap">{codeText(r)}</td>
                {origins.some(Boolean) && <td>{origins[i]}</td>}
                {sum.counted > 0 && (
                  <>
                    <td className="tabular text-right whitespace-nowrap">{c.state === "done" && mnt(c.cost.value)}</td>
                    <td className="tabular text-right whitespace-nowrap">{c.state === "done" && c.cost.total != null && mnt(c.cost.total)}</td>
                  </>
                )}
                <td className={r.state === "ready" ? "" : "font-bold"}>{stateOf(r)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>

      <h2 className="mt-6 mb-2 break-after-avoid text-[14px] font-bold">Үндэслэл</h2>
      <ol>
        {rows.map((r, i) => {
          const c = costs[i];
          const ask = toAsk(r);
          const border = codeFlags(r.result, r.code, r.nat).filter((f) => f !== "excise" && f !== "fuel"); // the rates name those
          const facts = [...(r.nat ? rateLabels(r.nat, declQuantity(r).unit).map((x) => `${x.name} ${x.rate}`) : []), ...border.map((f) => FLAG_LABEL[f])];
          return (
            <li key={i} className="flex break-inside-avoid gap-3 border-t border-ink/25 py-2.5">
              <span className="tabular w-5 shrink-0">{i + 1}</span>
              <div className="flex flex-1 flex-col gap-1">
                <div className="flex items-baseline justify-between gap-4 font-bold">
                  <span>{r.source}</span>
                  <span className="tabular shrink-0 text-[14px]">{codeText(r)}</span>
                </div>
                <p>{codeName(r)}</p>
                {r.state !== "ready" && (
                  <p>
                    <b>{ask ? "Тодруулах" : stateOf(r)}:</b> {ask || "мэдүүлэхийн өмнө гаалийн зуучлагч кодыг батална."}
                  </p>
                )}
                <p>
                  {r.edited ? `AI-ийн санал болгосон ${formatCode(r.result.code)} кодын оронд гараар сонгосон.` : r.result.reason}
                  {r.natBy && ` «${r.natBy}» гэж бичсэн тул энэ 8 оронтой кодыг сонгосон.`}
                  {!!r.clarified?.length && ` Тодруулсан мэдээлэл: ${answersOf(r.clarified).join(", ")}.`}
                </p>
                {facts.length > 0 && <p>{facts.join(" · ")}</p>}
                {c.state === "done" && c.cost.deal && <p>{dealText(c.cost.deal)}</p>}
                <p className="text-[11px] text-ink/75">
                  {r.state === "ready" && `Хэрхэн сонгосон: ${decidedBy(r)}. `}
                  {!r.edited && r.result.steps?.map((s, k) => `${k + 1}) ${stepText(s)}. `)}
                </p>
              </div>
            </li>
          );
        })}
      </ol>

      <footer className="mt-3 break-inside-avoid border-t border-ink pt-2 text-[11px]">
        Кодын жагсаалт, татварын хувь хэмжээ: gaali.mn, {TARIFF_DATE}. Татварыг ойролцоогоор тооцсон, чөлөөлөлт, гаалийн хураамж ороогүй. «
        {STATE_LABEL.check}» төлөвтэй кодыг мэдүүлэхийн өмнө гаалийн зуучлагч шалгаж батална.
        {model?.model && ` AI загвар: ${model.model}${model.prompt_version ? `, ${model.prompt_version}` : ""}.`}
      </footer>
    </article>
  );
}
