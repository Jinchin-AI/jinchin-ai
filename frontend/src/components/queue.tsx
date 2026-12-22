"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { codeInfo, type Candidate } from "@/lib/api";
import { resolveDecision, type Decision } from "@/lib/decisions";
import { formatCode, leafText } from "@/lib/hs";
import { checkerOf, ROLE_INFO } from "@/lib/roles";
import { CodeInput, TypeOption } from "./code-input";
import { AlertIcon } from "./icons";
import { formatDate, useDecisions } from "./use-decisions";
import { useMe } from "./use-me";

const pill =
  "rounded-full px-[22px] py-[11px] text-sm font-semibold transition-colors outline-offset-2 focus-visible:outline-2 focus-visible:outline-brand disabled:cursor-not-allowed disabled:opacity-50";

export function Queue() {
  const { state, reload, setRows } = useDecisions("review");
  const me = useMe();
  /** A declarant's inbox: what clients and sales sent. Otherwise a senior's review. */
  const inbox = me?.role === "broker";
  const [resolved, setResolved] = useState(0);
  const all = state.status === "done" ? state.rows : [];
  // A senior's own work is what declarants escalated. What clients sent waits for a declarant first,
  // so it stands apart, still open to the senior.
  const early = inbox ? [] : all.filter((d) => d.submitted_role === "client" || d.submitted_role === "sales");
  const mine = inbox ? all : all.filter((d) => !early.includes(d));
  const item = (d: Decision) => (
    <ReviewItem
      key={d.id}
      decision={d}
      mnByCode={mnByCode}
      onResolved={() => {
        setRows((rows) => rows.filter((r) => r.id !== d.id));
        setResolved((n) => n + 1);
      }}
    />
  );
  const [mnByCode, setMnByCode] = useState<Record<string, string>>({});

  // Backfill official Mongolian names for older saved rows whose candidates lacked text_mn.
  useEffect(() => {
    if (state.status !== "done") return;
    const missing = new Set<string>();
    for (const d of state.rows) {
      if (!d.candidates.some((c) => c.hs6 === d.chosen_code && c.text_mn)) missing.add(d.chosen_code);
      for (const c of d.candidates) {
        if (!c.text_mn) missing.add(c.hs6);
      }
    }
    const list = [...missing];
    if (list.length === 0) return;
    let cancelled = false;
    (async () => {
      const next: Record<string, string> = {};
      for (let i = 0; i < list.length; i += 200) {
        const res = await codeInfo(list.slice(i, i + 200)).catch(() => []);
        for (const c of res) {
          if (c.text_mn) next[c.hs6] = c.text_mn;
        }
      }
      if (!cancelled && Object.keys(next).length > 0) {
        setMnByCode((prev) => ({ ...prev, ...next }));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [state]);

  return (
    <div className="flex w-full max-w-[880px] flex-col gap-5 md:pt-4">
      <div className="flex flex-col gap-2">
        <h1 className="anim-rise text-[clamp(32px,4vw,46px)] leading-[1.08] font-bold tracking-[-0.04em]">{inbox ? "Ирсэн бараа" : "Хянах бараа"}</h1>
        <p className="anim-rise text-[17px] text-ink/65" style={{ animationDelay: "60ms" }}>
          {me?.workspace?.name && <span className="font-medium text-ink">{me.workspace.name} · </span>}
          {inbox ? "Харилцагч, борлуулалтын ажилтны илгээсэн бараа. Кодыг шалгаад батална." : "Мэдүүлэгчийн хянуулсан бараа. Кодыг хянаж батална."}
        </p>
      </div>

      <div className="flex items-center gap-3 text-sm">
        <span className="text-ink/70">
          {state.status === "done" && (
            <>
              <span className="tabular font-semibold text-ink">{mine.length}</span> бараа {inbox ? "шалгуулахаар" : "хянуулахаар"} хүлээж байна
              {resolved > 0 && <> · {resolved} бараа {inbox ? "шалгасан" : "хянасан"}</>}
            </>
          )}
        </span>
        <button type="button" onClick={reload} className="ml-auto font-semibold text-brand underline-offset-4 hover:underline">
          Шинэчлэх
        </button>
      </div>

      <div aria-live="polite" className="contents">
        {state.status === "loading" && (
          <div role="status" className="flex flex-col gap-3">
            <span className="sr-only">Ачаалж байна…</span>
            {[0, 1].map((i) => (
              <div key={i} className="h-40 animate-pulse rounded-3xl bg-ink/[0.03]" />
            ))}
          </div>
        )}

        {state.status === "error" && (
          <div role="alert" className="flex items-center gap-2 rounded-3xl bg-warn/[0.06] p-6 text-[15px]">
            <AlertIcon className="size-4 text-warn" />
            <span className="font-semibold text-warn">Ачаалж чадсангүй.</span> {state.message}
          </div>
        )}

        {state.status === "done" && mine.length === 0 && (
          <div className="anim-rise flex flex-col items-start gap-2 rounded-[24px] bg-paper px-7 py-8 shadow-[var(--shadow)] ring-1 ring-line">
            <p className="text-lg font-bold tracking-[-0.015em]">{inbox ? "Одоогоор ирсэн бараа алга." : "Хянах бараа алга."}</p>
            <p className="text-[15px] text-ink/65">{inbox ? "Харилцагчийн илгээсэн бараа энд ирнэ." : "Мэдүүлэгч хянуулсан бараа энд ирнэ."}</p>
            <Link href="/invoice" className="mt-2 rounded-full bg-brand/10 px-5 py-2.5 text-[15px] font-semibold text-brand hover:bg-brand/15">
              Нэхэмжлэх оруулах
            </Link>
          </div>
        )}

        {mine.map(item)}

        {early.length > 0 && (
          <details className="group flex flex-col gap-4">
            <summary className="cursor-pointer list-none rounded-full px-1 py-2 text-[15px] text-ink/70 hover:text-ink [&::-webkit-details-marker]:hidden">
              <span className="font-semibold text-ink">Мэдүүлэгч шалгаж амжаагүй</span> <span className="tabular">{early.length}</span>
              <span className="ml-2 text-sm">· харилцагчийн илгээсэн бараа</span>
            </summary>
            <div className="mt-4 flex flex-col gap-5">{early.map(item)}</div>
          </details>
        )}
      </div>
    </div>
  );
}

function ReviewItem({
  decision: d,
  mnByCode,
  onResolved,
}: {
  decision: Decision;
  mnByCode: Record<string, string>;
  onResolved: () => void;
}) {
  const [code, setCode] = useState(d.chosen_code);
  const [typing, setTyping] = useState(false);
  const [typed, setTyped] = useState<Candidate[]>([]);
  // Starts with the clerk's note, e.g. the answers to the AI's questions: saving replaces the note.
  const [note, setNote] = useState(d.note ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const known = [...typed, ...d.candidates];
  const candidates = known.some((c) => c.hs6 === code) ? known : [{ rank: 0, hs6: code, text: "", similarity: 0 }, ...known];
  const labelOf = (c: { hs6: string; text: string; text_mn?: string }) =>
    c.text_mn || mnByCode[c.hs6] || c.text;
  const selected = candidates.find((c) => c.hs6 === code);
  const text = selected ? labelOf(selected) : "";

  async function resolve() {
    setBusy(true);
    setError(null);
    try {
      await resolveDecision(d.id, code, note.trim() || null);
      onResolved();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  }

  return (
    <article className="anim-rise flex flex-col gap-4 rounded-[26px] bg-paper p-6 shadow-[var(--shadow)] ring-1 ring-line md:px-8 md:py-7">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <p className="min-w-0 flex-1 text-[13px] text-ink/65">
          {formatDate(d.created_at)}
          {d.created_by_name && (
            <>
              {" "}· илгээсэн <span className="font-semibold text-ink/80">{d.created_by_name}</span>
              {d.submitted_role && ` (${ROLE_INFO[d.submitted_role].label})`}
            </>
          )}
        </p>
        <span className="rounded-full bg-warn/10 px-2.5 py-1 text-xs font-semibold text-warn">
          {d.submitted_role ? checkerOf(d.submitted_role) : "Ахлах хянана"}
        </span>
      </div>
      <p className="text-[19px] leading-snug font-semibold tracking-[-0.015em] break-words">{d.description}</p>
      {d.client_name && <p className="-mt-2 text-sm font-medium text-brand">{d.client_name}</p>}
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className="tabular text-[clamp(30px,4vw,40px)] leading-none font-bold tracking-[-0.03em]">{formatCode(code)}</span>
        <span className="text-sm text-ink/65">
          {code === d.suggested_code ? "AI-ийн санал" : <>AI-ийн санал <span className="tabular font-semibold">{formatCode(d.suggested_code)}</span></>}
          {d.changed && code === d.chosen_code && code !== d.suggested_code && " · илгээгч сонгосон"}
          {d.confidence != null && ` · Тохирох магадлал ${Math.round(d.confidence * 100)}%`}
        </span>
      </div>
      {text && <p className="line-clamp-2 text-sm text-ink/65">{text.replaceAll(" > ", " › ")}</p>}
      {d.reason && <p className="text-[15px] leading-relaxed text-ink/85">{d.reason}</p>}
      <Compared list={d.candidates} code={code} labelOf={labelOf} disabled={busy} onPick={setCode} />

      <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="flex flex-col gap-1.5">
          <label htmlFor={`code-${d.id}`} className="text-xs font-medium text-ink/70">
            Эцсийн код
          </label>
          <select
            id={`code-${d.id}`}
            value={code}
            disabled={busy}
            onChange={(e) => (e.target.value ? setCode(e.target.value) : setTyping(true))}
            className="tabular w-full min-w-0 truncate rounded-xl border border-ink/20 bg-paper px-3 py-2.5 text-[15px] font-semibold focus:border-brand focus:outline-2 focus:outline-brand/25"
          >
            {candidates.map((c) => {
              const label = labelOf(c);
              return (
                <option key={c.hs6} value={c.hs6}>
                  {formatCode(c.hs6)}
                  {label && ` — ${leafText(label).slice(0, 60)}`}
                  {c.hs6 === d.suggested_code ? " (AI)" : ""}
                </option>
              );
            })}
            <TypeOption />
          </select>
          {typing && (
            <CodeInput
              label="Код бичих"
              onCancel={() => setTyping(false)}
              onCode={({ cand }) => {
                if (!known.some((c) => c.hs6 === cand.hs6)) setTyped([cand, ...typed]);
                setCode(cand.hs6);
                setTyping(false);
              }}
            />
          )}
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor={`note-${d.id}`} className="text-xs font-medium text-ink/70">
            Тэмдэглэл (заавал биш)
          </label>
          <textarea
            id={`note-${d.id}`}
            value={note}
            disabled={busy}
            onChange={(e) => setNote(e.target.value)}
            rows={3}
            maxLength={500}
            placeholder="Яагаад энэ кодыг сонгосноо бичнэ үү"
            className="resize-none rounded-xl border border-ink/20 bg-paper px-3 py-2 text-sm placeholder:text-ink/45 focus:border-brand focus:outline-2 focus:outline-brand/25"
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        {error && (
          <p role="alert" className="flex items-center gap-2 text-sm text-warn">
            <AlertIcon className="size-4" /> {error}
          </p>
        )}
        <button type="button" onClick={resolve} disabled={busy} className={`${pill} ml-auto bg-brand text-on-brand hover:bg-brand-strong`}>
          {busy ? "Хадгалж байна…" : `Батлах · ${formatCode(code)}`}
        </button>
      </div>
    </article>
  );
}

/** A subheading's own words; a bare «Бусад» (other) says nothing without its heading. */
function nameOf(path: string): string {
  const parts = path.split(" > ");
  const leaf = leafText(path);
  const heading = (parts[1] ?? "").replace(/\.$/, "");
  return parts.length > 2 && heading && leaf.length < 40 ? `${leaf} · ${heading}` : leaf;
}

/** «AI юуг харьцуулсан бэ»: the closest codes the search found, by similarity; one click makes one the final code. */
function Compared({ list, code, labelOf, disabled, onPick }: {
  list: Candidate[];
  code: string;
  labelOf: (c: Candidate) => string;
  disabled: boolean;
  onPick: (hs6: string) => void;
}) {
  const top = [...list].filter((c) => c.similarity > 0).sort((a, b) => b.similarity - a.similarity).slice(0, 3);
  if (top.length < 2) return null;
  return (
    <div className="flex flex-col gap-1 rounded-[18px] bg-ink/[0.04] p-3">
      <p className="px-2 pt-1 pb-1.5 text-sm font-semibold">AI юуг харьцуулсан бэ</p>
      {top.map((c) => {
        const on = c.hs6 === code;
        return (
          <button
            key={c.hs6}
            type="button"
            disabled={disabled}
            aria-pressed={on}
            onClick={() => onPick(c.hs6)}
            className={`flex flex-col gap-1.5 rounded-xl px-2 py-2 text-left outline-offset-1 transition-colors focus-visible:outline-2 focus-visible:outline-brand ${on ? "bg-paper shadow-[var(--shadow)] ring-1 ring-line" : "hover:bg-paper/60"}`}
          >
            <span className="flex items-center gap-3">
              <span className="tabular w-[72px] shrink-0 text-sm font-bold">{formatCode(c.hs6)}</span>
              <span className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-ink/10">
                <span className={`block h-full rounded-full ${on ? "bg-brand" : "bg-ink/30"}`} style={{ width: `${Math.max(4, c.similarity * 100)}%` }} />
              </span>
              <span className="tabular w-9 shrink-0 text-right text-[13px] text-ink/65">{c.similarity.toFixed(2)}</span>
            </span>
            <span className="truncate pl-[84px] text-[13px] text-ink/65 max-sm:pl-0">{nameOf(labelOf(c))}</span>
          </button>
        );
      })}
    </div>
  );
}
