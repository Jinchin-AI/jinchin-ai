"use client";

import { useState } from "react";
import { STATUS_LABEL, type Decision, type DecisionStatus } from "@/lib/decisions";
import { formatCode, isNatOf } from "@/lib/hs";
import { checkerOf, ROLE_INFO } from "@/lib/roles";
import { AlertIcon } from "./icons";
import { formatDate, useDecisions } from "./use-decisions";
import { useMe } from "./use-me";

/** For a row sent for checking, say who will check it. */
const statusText = (d: Decision) => (d.status === "review" && d.submitted_role ? checkerOf(d.submitted_role) : STATUS_LABEL[d.status]);

const FILTERS: { value: DecisionStatus | "all"; label: string }[] = [
  { value: "all", label: "Бүгд" },
  { value: "accepted", label: STATUS_LABEL.accepted },
  { value: "review", label: STATUS_LABEL.review },
  { value: "resolved", label: STATUS_LABEL.resolved },
];

const STATUS_STYLE: Record<DecisionStatus, string> = {
  accepted: "bg-brand/10 text-brand",
  review: "bg-warn/10 text-warn",
  resolved: "bg-ink/[0.06] text-ink/75",
};

export function History() {
  const { state, reload } = useDecisions();
  const me = useMe();
  const own = me?.role === "client";
  const [filter, setFilter] = useState<DecisionStatus | "all">("all");
  const [q, setQ] = useState("");

  const all = state.status === "done" ? state.rows : [];
  const needle = q.trim().toLowerCase();
  const rows = all.filter(
    (d) =>
      (filter === "all" || d.status === filter) &&
      (!needle || d.description.toLowerCase().includes(needle) || d.chosen_code.startsWith(needle.replaceAll(".", ""))),
  );
  const changed = all.filter((d) => d.changed).length;

  function downloadCsv() {
    const esc = (v: string) => `"${(/^[=+\-@]/.test(v) ? `'${v}` : v).replaceAll('"', '""')}"`;
    // Written as ="090121" so Excel keeps it as text and does not drop the leading zero.
    const code = (v: string) => (/^\d+$/.test(v) ? `"=""${v}"""` : esc(v));
    const csv = [
      ["created_at", "description", "chosen_btkus8", "chosen_btkus6", "ai_btkus6", "changed", "status", "note", "saved_by", "checked_by"].join(","),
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
          esc(d.created_by_name ?? ""),
          esc(d.resolved_by_name ?? ""),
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
        <h1 className="text-[32px] font-bold">{own ? "Миний илгээсэн бараа" : "Түүх"}</h1>
        <p className="text-[15px] text-ink/70">
          {own
            ? "Илгээсэн бараа тань мэдүүлэгч шалгасны дараа эцсийн кодтойгоо энд харагдана."
            : `${me?.companyName ? `${me.companyName}: ` : ""}баталсан болон хянуулсан барааны код.`}
        </p>
      </div>

      {state.status === "done" && all.length > 0 && (
        <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Stat label="Нийт" value={all.length} />
          <Stat label={STATUS_LABEL.accepted} value={all.filter((d) => d.status === "accepted").length} />
          <Stat label="Хянуулсан, хүлээгдэж буй" value={all.filter((d) => d.status === "review").length} />
          <Stat label="Кодыг нь сольсон" value={`${Math.round((changed / all.length) * 100)}%`} />
        </dl>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <div role="radiogroup" aria-label="Төлөвөөр шүүх" className="flex flex-wrap gap-1.5">
          {FILTERS.map((f) => (
            <button
              key={f.value}
              type="button"
              role="radio"
              aria-checked={filter === f.value}
              onClick={() => setFilter(f.value)}
              className={`rounded-full px-3.5 py-1.5 text-sm focus-visible:outline-2 focus-visible:outline-brand ${
                filter === f.value ? "bg-brand/10 font-semibold text-brand" : "text-ink/70 hover:bg-ink/5"
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
        <label htmlFor="hq" className="sr-only">
          Барааны нэр, кодоор хайх
        </label>
        <input
          id="hq"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Барааны нэр эсвэл код…"
          className="ml-auto w-full rounded-full border border-ink/20 bg-paper px-4 py-2 text-sm placeholder:text-ink/45 focus:border-brand focus:outline-2 focus:outline-brand/25 md:w-40 md:max-w-64 md:flex-1"
        />
        {rows.length > 0 && (
          <button
            type="button"
            onClick={downloadCsv}
            className="rounded-full border border-ink/20 bg-paper px-3.5 py-1.5 text-sm font-semibold hover:bg-ink/5"
          >
            CSV татах
          </button>
        )}
        <button type="button" onClick={reload} className="text-sm font-semibold text-brand underline-offset-4 hover:underline">
          Шинэчлэх
        </button>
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
                  {!own && (
                    <th scope="col" className="px-4 py-3 font-medium">
                      Хэн
                    </th>
                  )}
                </tr>
              </thead>
              <tbody className="bg-paper">
                {rows.map((d) => (
                  <tr key={d.id} className="border-t border-ink/10 align-top first:border-t-0">
                    <td className="tabular px-4 py-3 whitespace-nowrap text-ink/60">{formatDate(d.created_at)}</td>
                    <td className="px-4 py-3">
                      <p className="font-medium">{d.description}</p>
                      {!own && d.client_name && <p className="mt-0.5 text-xs font-medium text-brand">{d.client_name}</p>}
                      {d.note && <p className="mt-0.5 text-xs text-ink/60">Тэмдэглэл: {d.note}</p>}
                    </td>
                    <td className="tabular px-4 py-3 font-semibold whitespace-nowrap">{formatCode(d.chosen_code)}</td>
                    <td className={`tabular px-4 py-3 whitespace-nowrap ${d.changed ? "text-ink/50 line-through" : "text-ink/60"}`}>
                      {formatCode(d.suggested_code)}
                    </td>
                    <td className="px-4 py-3">
                      <span className={`rounded-full px-2.5 py-1 text-xs font-semibold whitespace-nowrap ${STATUS_STYLE[d.status]}`}>
                        {statusText(d)}
                      </span>
                    </td>
                    {!own && (
                      <td className="px-4 py-3 text-xs text-ink/70">
                        {d.created_by_name && (
                          <p className="whitespace-nowrap">
                            <span className="font-medium text-ink">{d.created_by_name}</span>
                            {d.submitted_role && ` · ${ROLE_INFO[d.submitted_role].label}`}
                          </p>
                        )}
                        {d.resolved_by_name && <p className="mt-0.5 whitespace-nowrap">Хянасан: {d.resolved_by_name}</p>}
                      </td>
                    )}
                  </tr>
                ))}
                {rows.length === 0 && (
                  <tr>
                    <td colSpan={own ? 5 : 6} className="px-4 py-10 text-center text-ink/60">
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

function Stat({ label, value }: { label: string; value: number | string }) {
  return (
    <div className="flex flex-col gap-0.5 rounded-2xl bg-ink/[0.03] px-4 py-3">
      <dt className="text-xs text-ink/70">{label}</dt>
      <dd className="tabular text-2xl font-bold">{value}</dd>
    </div>
  );
}
