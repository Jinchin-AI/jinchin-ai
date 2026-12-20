"use client";

import Link from "next/link";
import { useState } from "react";
import { STATUS_LABEL, type DecisionStatus } from "@/lib/decisions";
import { formatCode, isNatOf } from "@/lib/hs";
import { AlertIcon } from "./icons";
import { formatDate, useDecisions } from "./use-decisions";

const STATUS_STYLE: Record<DecisionStatus, string> = {
  accepted: "bg-brand/10 text-brand",
  review: "bg-warn/10 text-warn",
  resolved: "bg-ink/[0.06] text-ink/75",
};

export function History() {
  const { state } = useDecisions();
  const [q, setQ] = useState("");

  const all = state.status === "done" ? state.rows : [];
  const needle = q.trim().toLowerCase();
  const rows = all.filter(
    (d) =>
      !needle || d.description.toLowerCase().includes(needle) || d.chosen_code.startsWith(needle.replaceAll(".", "")),
  );
  const waiting = all.filter((d) => d.status === "review").length;

  function downloadCsv() {
    const esc = (v: string) => `"${(/^[=+\-@]/.test(v) ? `'${v}` : v).replaceAll('"', '""')}"`;
    // Written as ="090121" so Excel keeps it as text and does not drop the leading zero.
    const code = (v: string) => (/^\d+$/.test(v) ? `"=""${v}"""` : esc(v));
    const csv = [
      ["created_at", "description", "chosen_btkus8", "chosen_btkus6", "ai_btkus6", "changed", "status", "note"].join(","),
      ...rows.map((d) =>
        [
          d.created_at,
          esc(d.description),
          code(isNatOf(d.nat_code, d.chosen_code) ? d.nat_code : ""),
          code(d.chosen_code),
          code(d.suggested_code),
          d.changed ? "yes" : "no",
          d.status,
          esc(d.note ?? ""),
        ].join(","),
      ),
    ].join("\n");
    const url = URL.createObjectURL(new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: "jinchin-history.csv" });
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="flex w-full max-w-[1040px] flex-col gap-5">
      <div className="flex flex-col gap-1 text-center">
        <h1 className="text-[32px] font-bold">Түүх</h1>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {waiting > 0 && (
          <Link href="/queue" className="rounded-full bg-warn/10 px-4 py-2 text-sm font-semibold text-warn hover:bg-warn/20">
            Хянах {waiting} бараа
          </Link>
        )}
        <label htmlFor="hq" className="sr-only">
          Барааны нэр, кодоор хайх
        </label>
        <input
          id="hq"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Хайх"
          className="ml-auto w-full rounded-full border border-ink/20 bg-paper px-4 py-2 text-sm placeholder:text-ink/45 focus:border-brand focus:outline-2 focus:outline-brand/25 md:w-40 md:max-w-64 md:flex-1"
        />
        {rows.length > 0 && (
          <button
            type="button"
            onClick={downloadCsv}
            className="rounded-full border border-ink/20 bg-paper px-3.5 py-1.5 text-sm font-semibold hover:bg-ink/5"
          >
            Татах
          </button>
        )}
      </div>

      <div aria-live="polite" className="contents">
        {state.status === "loading" && <div role="status" aria-label="Ачаалж байна" className="h-64 animate-pulse rounded-3xl bg-ink/[0.03]" />}

        {state.status === "error" && (
          <div role="alert" className="flex items-center gap-2 rounded-3xl bg-warn/[0.06] p-6 text-[15px]">
            <AlertIcon className="size-4 text-warn" />
            <span className="font-semibold text-warn">Ачаалж чадсангүй.</span> {state.message}
          </div>
        )}

        {state.status === "done" && (
          <div className="overflow-x-auto rounded-3xl bg-ink/[0.03] p-2">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="text-xs text-ink/70">
                <tr>
                  <th scope="col" className="px-4 py-3 font-medium">Огноо</th>
                  <th scope="col" className="px-4 py-3 font-medium">Бараа</th>
                  <th scope="col" className="px-4 py-3 font-medium">Код</th>
                  <th scope="col" className="px-4 py-3 font-medium">AI-ийн санал</th>
                  <th scope="col" className="px-4 py-3 font-medium">Төлөв</th>
                </tr>
              </thead>
              <tbody className="bg-paper">
                {rows.map((d) => (
                  <tr key={d.id} className="border-t border-ink/10 align-top first:border-t-0">
                    <td className="tabular px-4 py-3 whitespace-nowrap text-ink/60">{formatDate(d.created_at)}</td>
                    <td className="px-4 py-3">
                      <p className="font-medium">{d.description}</p>
                      {d.note && <p className="mt-0.5 text-xs text-ink/60">Тэмдэглэл: {d.note}</p>}
                    </td>
                    <td className="tabular px-4 py-3 font-semibold whitespace-nowrap">{formatCode(d.chosen_code)}</td>
                    <td className={`tabular px-4 py-3 whitespace-nowrap ${d.changed ? "text-ink/50 line-through" : "text-ink/60"}`}>
                      {formatCode(d.suggested_code)}
                    </td>
                    <td className="px-4 py-3">
                      <span className={`rounded-full px-2.5 py-1 text-xs font-semibold whitespace-nowrap ${STATUS_STYLE[d.status]}`}>
                        {STATUS_LABEL[d.status]}
                      </span>
                    </td>
                  </tr>
                ))}
                {rows.length === 0 && (
                  <tr>
                    <td colSpan={5} className="px-4 py-10 text-center text-ink/60">
                      {all.length === 0 ? "Одоогоор хадгалсан код алга." : "Тохирох бараа алга."}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
