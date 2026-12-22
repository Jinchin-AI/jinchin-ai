"use client";

import Link from "next/link";
import { useState } from "react";
import { csvCode, csvText, saveCsv } from "@/lib/csv";
import { formatCode, formatNatCode } from "@/lib/hs";
import type { ClientProduct } from "@/lib/server/shipments-store";
import { quiet } from "./dashboard/parts";

const FILTERS = [
  { id: "all", label: "Бүгд" },
  { id: "ready", label: "Эцсийн код" },
  { id: "checking", label: "Шалгаж байна" },
] as const;

/** A client's own products: what it is, its code, and whether that code is final. Nothing about how the company works. */
export function ClientHistory({ list, dates }: { list: ClientProduct[]; /** Of each product, already written out. */ dates: Record<string, string> }) {
  const [filter, setFilter] = useState<(typeof FILTERS)[number]["id"]>("all");
  const [q, setQ] = useState("");
  const needle = q.trim().toLowerCase();
  const digits = needle.replaceAll(".", "");
  const shown = list.filter(
    (p) => (filter === "all" || (filter === "checking") === p.checking) && (!needle || p.description.toLowerCase().includes(needle) || (/^\d+$/.test(digits) && (p.nat ?? p.code).startsWith(digits))),
  );

  const download = () =>
    saveCsv(
      "minii-baraa.csv",
      [
        ["Бараа", "БТКУС 6", "БТКУС 8", "Төлөв", "Ачаа", "Огноо"].map(csvText).join(","),
        ...shown.map((p) => [csvText(p.description), csvCode(p.code), csvCode(p.nat ?? ""), csvText(p.checking ? "Шалгаж байна" : "Эцсийн код"), csvText(p.ship?.name ?? ""), csvText(dates[p.key])].join(",")),
      ].join("\n"),
    );

  if (list.length === 0) {
    return (
      <div className="flex flex-col items-start gap-3 rounded-3xl border border-ink/10 bg-paper p-6">
        <p className="text-[15px] text-ink/70">Илгээсэн бараа алга. Нэхэмжлэхээ илгээхэд бараа бүрийн код энд үлдэнэ.</p>
        <Link href="/invoice" className={quiet}>
          Нэхэмжлэх оруулах
        </Link>
      </div>
    );
  }
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <div role="radiogroup" aria-label="Төлөвөөр шүүх" className="flex flex-wrap gap-1.5">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              role="radio"
              aria-checked={filter === f.id}
              onClick={() => setFilter(f.id)}
              className={`rounded-full px-3.5 py-1.5 text-sm focus-visible:outline-2 focus-visible:outline-brand ${filter === f.id ? "bg-brand/10 font-semibold text-brand-strong" : "text-ink/70 hover:bg-ink/5"}`}
            >
              {f.label} <span className="tabular">{f.id === "all" ? list.length : list.filter((p) => p.checking === (f.id === "checking")).length}</span>
            </button>
          ))}
        </div>
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          aria-label="Барааны нэр, кодоор хайх"
          placeholder="Барааны нэр эсвэл код…"
          className="w-full rounded-full border border-ink/20 bg-paper px-4 py-2 text-sm placeholder:text-ink/65 focus:border-brand focus:outline-2 focus:outline-brand/25 md:ml-auto md:w-60"
        />
        {shown.length > 0 && (
          <button type="button" onClick={download} className={quiet}>
            CSV татах
          </button>
        )}
      </div>
      <ul aria-live="polite" className="divide-y divide-ink/10 rounded-3xl border border-ink/10 bg-paper px-5">
        {shown.map((p) => (
          <li key={p.key} className="flex flex-wrap items-center gap-x-4 gap-y-1.5 py-3.5">
            <div className="min-w-0 flex-1 basis-60">
              <p className="text-[15px] font-semibold break-words">{p.description}</p>
              <p className="text-[13px] text-ink/65">
                {dates[p.key]}
                {p.ship && (
                  <>
                    {" · "}
                    <Link href={`/shipments/${p.ship.id}`} className="font-medium text-brand underline-offset-4 hover:underline">
                      {p.ship.name}
                    </Link>
                  </>
                )}
              </p>
            </div>
            <div className="flex items-center gap-3 sm:justify-end">
              <span className={`tabular text-[15px] ${p.checking ? "text-ink/65" : "font-bold"}`}>{p.nat ? formatNatCode(p.nat) : formatCode(p.code)}</span>
              <span className={`rounded-full px-2.5 py-1 text-xs font-semibold whitespace-nowrap sm:min-w-28 sm:text-center ${p.checking ? "bg-ink/[0.06] text-ink/75" : "bg-brand/10 text-brand-strong"}`}>
                {p.checking ? "Шалгаж байна" : "Эцсийн код"}
              </span>
            </div>
          </li>
        ))}
        {shown.length === 0 && <li className="py-10 text-center text-sm text-ink/65">Тохирох бараа алга.</li>}
      </ul>
    </>
  );
}
