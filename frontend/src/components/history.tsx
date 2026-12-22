"use client";

import Link from "next/link";
import { useState } from "react";
import { csvCode, csvText, saveCsv } from "@/lib/csv";
import { CHANGE_REASON } from "@/lib/review-reasons";
import { formatCode, formatNatCode, fullCode } from "@/lib/hs";
import type { HistoryRow } from "@/lib/server/review";
import { quiet } from "./dashboard/parts";

const STATE = {
  done: { label: "Батлагдсан", tone: "bg-brand/10 text-brand-strong" },
  broker: { label: "Мэдүүлэгч шалгана", tone: "bg-warn/10 text-warn" },
  senior: { label: "Ахлах хянана", tone: "bg-warn/10 text-warn" },
};
type Filter = "all" | keyof typeof STATE | "changed" | "fixed";
const FILTERS: { id: Filter; label: string }[] = [
  { id: "all", label: "Бүх код" },
  { id: "done", label: STATE.done.label },
  { id: "broker", label: STATE.broker.label },
  { id: "senior", label: STATE.senior.label },
  { id: "changed", label: "AI-ийн кодыг сольсон" },
  { id: "fixed", label: "Хяналтаар зассан" },
];
const PAGE = 50;
const isIn = (r: HistoryRow, f: Filter) => f === "all" || (f === "fixed" ? r.why !== null : f === "changed" ? r.ai !== null && r.state === "done" : r.state === f);

/** The company's saved codes, for staff. The figures on top are also the filters. */
export function History({ rows, dates, full }: { rows: HistoryRow[]; /** Of each row, already written out. */ dates: Record<string, string>; /** Older codes were left out. */ full: boolean }) {
  const [filter, setFilter] = useState<Filter>("all");
  const [q, setQ] = useState("");
  const [n, setN] = useState(PAGE);
  const needle = q.trim().toLowerCase();
  const digits = needle.replaceAll(".", "");
  const found = rows.filter((r) => !needle || [r.description, r.by, r.checkedBy, r.ship?.name, r.client].some((t) => t?.toLowerCase().includes(needle)) || (/^\d+$/.test(digits) && (r.nat ?? r.code).startsWith(digits)));
  const shown = found.filter((r) => isIn(r, filter));

  const download = () =>
    saveCsv(
      "jinchin-history.csv",
      [
        ["Огноо", "Бараа", "БТКУС 6", "БТКУС 8", "AI-ийн код", "Илгээсэн код", "Зассан шалтгаан", "Төлөв", "Харилцагч", "Ачаа", "Хадгалсан", "Хянасан", "Тэмдэглэл"].map(csvText).join(","),
        ...shown.map((r) =>
          [csvText(dates[r.id]), csvText(r.description), csvCode(r.code), csvCode(r.nat ?? ""), csvCode(r.ai ?? r.code), csvCode(r.from ?? ""), csvText(r.why ? CHANGE_REASON[r.why] : ""), csvText(STATE[r.state].label), csvText(r.client ?? ""), csvText(r.ship?.name ?? ""), csvText(r.by), csvText(r.checkedBy ?? ""), csvText(r.note ?? "")].join(","),
        ),
      ].join("\n"),
    );

  return (
    <>
      <div role="radiogroup" aria-label="Төлөвөөр шүүх" className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        {FILTERS.map((f) => (
          <button
            key={f.id}
            type="button"
            role="radio"
            aria-checked={filter === f.id}
            onClick={() => {
              setFilter(f.id);
              setN(PAGE);
            }}
            className={`flex flex-col justify-between gap-0.5 rounded-2xl border px-4 py-3 text-left focus-visible:outline-2 focus-visible:outline-brand ${filter === f.id ? "border-brand bg-paper" : "border-transparent bg-ink/[0.03] hover:bg-ink/[0.06]"}`}
          >
            <span className="text-xs text-ink/70">{f.label}</span>
            <span className="tabular text-2xl font-bold">{found.filter((r) => isIn(r, f.id)).length}</span>
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <input
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setN(PAGE);
          }}
          aria-label="Бараа, код, ачаа, хүнээр хайх"
          placeholder="Бараа, код, ачаа, хүнээр хайх"
          className="w-full rounded-full border border-ink/20 bg-paper px-4 py-2 text-sm placeholder:text-ink/65 focus:border-brand focus:outline-2 focus:outline-brand/25 sm:w-80"
        />
        <p role="status" className="text-sm text-ink/65">
          <span className="tabular">{shown.length}</span> бараа{full && ", сүүлийн 1000-аас"}
        </p>
        {shown.length > 0 && (
          <button type="button" onClick={download} className={`${quiet} sm:ml-auto`}>
            CSV татах
          </button>
        )}
      </div>
      <div className="overflow-hidden rounded-3xl border border-ink/10 bg-paper">
        {shown.length === 0 && <p className="px-5 py-10 text-sm text-ink/65">{rows.length === 0 ? "Одоогоор хадгалсан код алга." : "Тохирох бараа алга."}</p>}
        {shown.length > 0 && (
          <table aria-label="Хадгалсан код" className="w-full text-left text-sm max-md:block">
            <thead className="border-b border-ink/10 text-xs text-ink/70 max-md:sr-only">
              <tr>
                {["Бараа", "Код", "Төлөв", "Хэн, хэзээ"].map((h) => (
                  <th key={h} scope="col" className="px-3 py-3 font-medium first:pl-5 last:pr-5">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-ink/10 max-md:block">
              {shown.slice(0, n).map((r) => (
                <tr key={r.id} className="align-top max-md:flex max-md:flex-wrap max-md:items-baseline max-md:gap-x-3 max-md:gap-y-1.5 max-md:px-4 max-md:py-4">
                  <th scope="row" className="px-3 py-3 font-normal first:pl-5 max-md:w-full max-md:p-0 max-md:first:pl-0">
                    <span className="block text-[15px] font-semibold break-words">{r.description}</span>
                    {r.client && <span className="block text-[13px] text-ink/70">{r.client}</span>}
                    {r.ship && (
                      <Link href={`/shipments/${r.ship.id}`} className="text-[13px] font-medium text-brand underline-offset-4 hover:underline">
                        {r.ship.name}
                      </Link>
                    )}
                    {r.why && <span className="block text-[13px] text-ink/80">Зассан шалтгаан: {CHANGE_REASON[r.why]}</span>}
                    {r.note && <span className="block max-w-prose text-[13px] break-words text-ink/65">{r.note}</span>}
                  </th>
                  <td className="tabular px-3 py-3 whitespace-nowrap max-md:p-0">
                    <span className="text-[15px] font-semibold">{fullCode(r.code, r.nat)}</span>
                    {!r.nat && <span className="block text-[13px] text-warn">8 оронтой код дутуу</span>}
                    {r.from && <span className="block text-[13px] text-ink/65">Илгээсэн: {formatNatCode(r.from)}</span>}
                    {r.ai && <span className="block text-[13px] text-ink/65">AI: {formatCode(r.ai)}</span>}
                  </td>
                  <td className="px-3 py-3 max-md:p-0">
                    <span className={`inline-block rounded-full px-2.5 py-1 text-xs font-semibold whitespace-nowrap ${STATE[r.state].tone}`}>{STATE[r.state].label}</span>
                  </td>
                  <td className="px-3 py-3 text-[13px] text-ink/65 last:pr-5 max-md:w-full max-md:p-0">
                    <span className="block">
                      <span className="font-medium text-ink/85">{r.by}</span> · {dates[r.id]}
                    </span>
                    {r.checkedBy && <span className="block">Хянасан: {r.checkedBy}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      {shown.length > n && (
        <button type="button" onClick={() => setN(n + PAGE)} className={`${quiet} self-center`}>
          Цааш үзэх <span className="tabular">({shown.length - n})</span>
        </button>
      )}
    </>
  );
}
