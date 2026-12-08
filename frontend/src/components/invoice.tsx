"use client";

import Link from "next/link";
import { useState } from "react";
import { ApiError, classifyMany, MAX_LINES, type ClassifyResult } from "@/lib/api";
import { saveDecisions } from "@/lib/decisions";
import { formatCode, leafText } from "@/lib/hs";
import { AlertIcon, CheckIcon } from "./icons";

const SAMPLE = `Men's cotton knit T-shirt, short sleeve
Laptop computer 15.6", 1.8 kg
Portland cement, grey, 50 kg bags
Front brake pads for passenger cars
Stainless steel kitchen sink, single bowl
LED light bulbs, E27, 9W`;

type Choice = "accepted" | "review";
type Row = { result: ClassifyResult; code: string; choice: Choice };

type State =
  | { status: "idle" }
  | { status: "loading"; count: number }
  | { status: "done"; rows: Row[]; ms: number }
  | { status: "error"; message: string };

type Save = { state: "idle" } | { state: "saving" } | { state: "saved"; accepted: number; review: number } | { state: "error"; message: string };

const pill =
  "rounded-full px-[22px] py-[11px] text-sm font-semibold transition-colors outline-offset-2 focus-visible:outline-2 focus-visible:outline-brand disabled:cursor-not-allowed disabled:opacity-50";

function lines(text: string): string[] {
  return text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
}

export function Invoice() {
  const [text, setText] = useState("");
  const [state, setState] = useState<State>({ status: "idle" });
  const [save, setSave] = useState<Save>({ state: "idle" });

  const items = lines(text);
  const tooMany = items.length > MAX_LINES;

  async function run() {
    if (items.length === 0 || tooMany) return;
    setSave({ state: "idle" });
    setState({ status: "loading", count: items.length });
    const t = performance.now();
    try {
      const results = await classifyMany(items);
      setState({
        status: "done",
        ms: Math.round(performance.now() - t),
        rows: results.map((result) => ({
          result,
          code: result.code,
          choice: result.needs_review ? "review" : "accepted",
        })),
      });
    } catch (e) {
      setState({ status: "error", message: e instanceof ApiError || e instanceof Error ? e.message : String(e) });
    }
  }

  function update(i: number, patch: Partial<Row>) {
    if (state.status !== "done") return;
    setSave({ state: "idle" });
    setState({ ...state, rows: state.rows.map((r, j) => (j === i ? { ...r, ...patch } : r)) });
  }

  function setAll(choice: Choice) {
    if (state.status !== "done") return;
    setSave({ state: "idle" });
    setState({ ...state, rows: state.rows.map((r) => ({ ...r, choice })) });
  }

  async function saveAll(rows: Row[]) {
    setSave({ state: "saving" });
    try {
      await saveDecisions(
        rows.map((r) => ({
          description: r.result.description,
          suggested_code: r.result.code,
          chosen_code: r.code,
          status: r.choice,
          candidates: r.result.candidates,
        })),
      );
      setSave({
        state: "saved",
        accepted: rows.filter((r) => r.choice === "accepted").length,
        review: rows.filter((r) => r.choice === "review").length,
      });
    } catch (e) {
      setSave({ state: "error", message: e instanceof Error ? e.message : String(e) });
    }
  }

  return (
    <div className="flex w-full max-w-[1040px] flex-col gap-5">
      <div className="flex flex-col gap-1 text-center">
        <h1 className="text-[32px] font-bold">Нэхэмжлэх</h1>
        <p className="text-[15px] text-ink/70">Нэхэмжлэхийн барааны мөрүүдийг хуулж тавина. Нэг мөрөнд нэг бараа.</p>
      </div>

      <div className="flex flex-col gap-3 rounded-3xl bg-ink/[0.03] p-4 md:p-6">
        <label htmlFor="lines" className="sr-only">
          Барааны мөрүүд
        </label>
        <textarea
          id="lines"
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={7}
          spellCheck={false}
          placeholder={"Барааны тайлбар нэг мөрөнд нэг\nжишээ нь: Portland cement, grey, 50 kg bags"}
          className="w-full resize-y rounded-2xl border border-ink/20 bg-white px-4 py-3 text-[15px] leading-6 placeholder:text-ink/45 focus:border-brand focus:outline-2 focus:outline-brand/25"
        />
        <div className="flex flex-wrap items-center gap-3">
          <span className={`tabular text-sm ${tooMany ? "font-semibold text-warn" : "text-ink/70"}`}>
            {items.length} / {MAX_LINES} мөр
            {tooMany && " — нэг удаад 200 хүртэл"}
          </span>
          {!text && (
            <button
              type="button"
              onClick={() => setText(SAMPLE)}
              className="text-sm font-semibold text-brand underline-offset-4 hover:underline"
            >
              Жишээ нэхэмжлэх оруулах
            </button>
          )}
          {text && (
            <button
              type="button"
              onClick={() => {
                setText("");
                setState({ status: "idle" });
                setSave({ state: "idle" });
              }}
              className="text-sm text-ink/70 underline-offset-4 hover:underline"
            >
              Цэвэрлэх
            </button>
          )}
          <button
            type="button"
            onClick={run}
            disabled={items.length === 0 || tooMany || state.status === "loading"}
            className={`${pill} ml-auto bg-brand text-white hover:bg-brand-strong`}
          >
            {state.status === "loading" ? "Хайж байна…" : "Код олох"}
          </button>
        </div>
      </div>

      <div aria-live="polite" className="contents">
        {state.status === "loading" && (
          <div role="status" className="flex flex-col gap-2 rounded-3xl bg-ink/[0.03] p-6">
            <p className="text-sm font-medium text-ink/70">{state.count} мөрийн кодыг хайж байна…</p>
            {Array.from({ length: Math.min(state.count, 5) }, (_, i) => (
              <div key={i} className="h-11 animate-pulse rounded-xl bg-white" />
            ))}
          </div>
        )}

        {state.status === "error" && (
          <div role="alert" className="flex items-center gap-2 rounded-3xl bg-warn/[0.06] p-6 text-[15px]">
            <AlertIcon className="size-4 text-warn" />
            <span className="font-semibold text-warn">Код олж чадсангүй.</span> {state.message}
          </div>
        )}

        {state.status === "done" && (
          <Results rows={state.rows} ms={state.ms} save={save} onUpdate={update} onSetAll={setAll} onSave={saveAll} />
        )}
      </div>
    </div>
  );
}

function Results({
  rows,
  ms,
  save,
  onUpdate,
  onSetAll,
  onSave,
}: {
  rows: Row[];
  ms: number;
  save: Save;
  onUpdate: (i: number, patch: Partial<Row>) => void;
  onSetAll: (choice: Choice) => void;
  onSave: (rows: Row[]) => void;
}) {
  const accepted = rows.filter((r) => r.choice === "accepted").length;
  const review = rows.length - accepted;
  const locked = save.state === "saving" || save.state === "saved";

  function downloadCsv() {
    // Quote every field; prefix cells Excel would run as a formula (=, +, -, @).
    const esc = (v: string) => `"${(/^[=+\-@]/.test(v) ? `'${v}` : v).replaceAll('"', '""')}"`;
    const csv = [
      ["#", "description", "hs6", "ai_hs6", "decision"].join(","),
      ...rows.map((r, i) =>
        [i + 1, esc(r.result.description), r.code, r.result.code, r.choice === "accepted" ? "accepted" : "review"].join(","),
      ),
    ].join("\n");
    const url = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: "jinchin-invoice.csv" });
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <section aria-label="Нэхэмжлэхийн үр дүн" className="flex flex-col gap-4 rounded-3xl bg-ink/[0.03] p-4 md:p-6">
      <div className="flex flex-wrap items-center gap-3">
        <p className="text-sm text-ink/70">
          <span className="font-semibold text-ink">{rows.length} мөр</span> · {(ms / 1000).toFixed(1)} сек
        </p>
        <div className="ml-auto flex flex-wrap items-center gap-2 text-sm">
          <span className="text-ink/70">Бүгдийг:</span>
          <button type="button" disabled={locked} onClick={() => onSetAll("accepted")} className="rounded-full border border-ink/20 bg-white px-3 py-1.5 hover:bg-ink/5 disabled:opacity-50">
            Батлах
          </button>
          <button type="button" disabled={locked} onClick={() => onSetAll("review")} className="rounded-full border border-ink/20 bg-white px-3 py-1.5 hover:bg-ink/5 disabled:opacity-50">
            Хянуулах
          </button>
        </div>
      </div>

      <div className="rounded-2xl bg-white md:overflow-x-auto">
        <table className="w-full text-left text-sm md:min-w-[760px]">
          <thead className="hidden text-xs text-ink/70 md:table-header-group">
            <tr className="border-b border-ink/10">
              <th scope="col" className="w-10 px-4 py-3 font-medium">#</th>
              <th scope="col" className="px-4 py-3 font-medium">Тайлбар</th>
              <th scope="col" className="w-[300px] px-4 py-3 font-medium">Код</th>
              <th scope="col" className="w-[200px] px-4 py-3 font-medium">Шийдвэр</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => {
              const changed = r.code !== r.result.code;
              return (
                <tr key={i} className="grid grid-cols-[2rem_1fr] border-b border-ink/10 py-2 align-top last:border-b-0 md:table-row md:py-0">
                  <td className="tabular row-span-3 py-2 pl-4 text-ink/50 md:table-cell md:px-4 md:py-3">{i + 1}</td>
                  <td className="px-4 py-1.5 md:py-3">
                    <p className="font-medium">{r.result.description}</p>
                    {changed && <p className="mt-0.5 text-xs text-ink/60">AI санал: {formatCode(r.result.code)}</p>}
                  </td>
                  <td className="min-w-0 px-4 py-1.5 md:py-3">
                    <label className="sr-only" htmlFor={`code-${i}`}>
                      {i + 1}-р мөрийн код
                    </label>
                    <select
                      id={`code-${i}`}
                      value={r.code}
                      disabled={locked}
                      onChange={(e) => onUpdate(i, { code: e.target.value })}
                      className="tabular w-full min-w-0 truncate rounded-lg border border-ink/20 bg-white px-2 py-1.5 font-semibold focus:border-brand focus:outline-2 focus:outline-brand/25 disabled:opacity-60"
                    >
                      {r.result.candidates.map((c) => (
                        <option key={c.hs6} value={c.hs6}>
                          {formatCode(c.hs6)} — {leafText(c.text).slice(0, 60)}
                        </option>
                      ))}
                    </select>
                    <p className="mt-1 line-clamp-2 text-xs text-ink/60">
                      {leafText(r.result.candidates.find((c) => c.hs6 === r.code)?.text ?? r.result.code_text)}
                    </p>
                  </td>
                  <td className="px-4 py-1.5 md:py-3">
                    <div role="radiogroup" aria-label={`${i + 1}-р мөрийн шийдвэр`} className="inline-flex rounded-full border border-ink/20 p-0.5">
                      {(["accepted", "review"] as const).map((c) => (
                        <button
                          key={c}
                          type="button"
                          role="radio"
                          aria-checked={r.choice === c}
                          disabled={locked}
                          onClick={() => onUpdate(i, { choice: c })}
                          className={`rounded-full px-3 py-1 text-[13px] font-semibold disabled:cursor-not-allowed ${
                            r.choice === c ? (c === "accepted" ? "bg-brand text-white" : "bg-warn/15 text-warn") : "text-ink/60 hover:text-ink"
                          }`}
                        >
                          {c === "accepted" ? "Батлах" : "Хянуулах"}
                        </button>
                      ))}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {save.state === "saved" ? (
        <div role="status" className="flex flex-wrap items-center gap-2 rounded-2xl bg-brand/10 px-4 py-3 text-sm text-brand">
          <CheckIcon className="size-4" />
          <span className="font-semibold">
            Хадгалагдлаа: {save.accepted} батлагдсан, {save.review} хянах дараалалд.
          </span>
          <Link href="/queue" className="text-ink/70 underline underline-offset-4 hover:text-ink">
            Дараалал
          </Link>
          <Link href="/history" className="text-ink/70 underline underline-offset-4 hover:text-ink">
            Түүх
          </Link>
          <button type="button" onClick={downloadCsv} className="ml-auto font-semibold text-ink underline-offset-4 hover:underline">
            CSV татах
          </button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-3">
          {save.state === "error" && (
            <p role="alert" className="flex items-center gap-2 text-sm text-warn">
              <AlertIcon className="size-4" /> Хадгалж чадсангүй. <span className="text-ink/75">{save.message}</span>
            </p>
          )}
          <button type="button" onClick={downloadCsv} className={`${pill} ml-auto border border-ink/20 bg-white hover:bg-ink/5`}>
            CSV татах
          </button>
          <button
            type="button"
            onClick={() => onSave(rows)}
            disabled={save.state === "saving"}
            className={`${pill} bg-brand text-white hover:bg-brand-strong`}
          >
            {save.state === "saving" ? "Хадгалж байна…" : `Хадгалах (${accepted} батлах · ${review} хянуулах)`}
          </button>
        </div>
      )}
    </section>
  );
}
