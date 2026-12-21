"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { codeInfo, type Candidate } from "@/lib/api";
import { resolveDecision, type Decision } from "@/lib/decisions";
import { formatCode, leafText } from "@/lib/hs";
import { checkerOf, ROLE_INFO } from "@/lib/roles";
import { CodeInput, TypeOption } from "./code-input";
import { AlertIcon, CheckIcon } from "./icons";
import { formatDate, useDecisions } from "./use-decisions";
import { useMe } from "./use-me";

const pill =
  "rounded-full px-[22px] py-[11px] text-sm font-semibold transition-colors outline-offset-2 focus-visible:outline-2 focus-visible:outline-brand disabled:cursor-not-allowed disabled:opacity-50";

export function Queue() {
  const { state, reload, setRows } = useDecisions("review");
  const me = useMe();
  const [resolved, setResolved] = useState(0);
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
    <div className="flex w-full max-w-[880px] flex-col gap-5">
      <div className="flex flex-col gap-1 text-center">
        <h1 className="text-[32px] font-bold">Хянах бараа</h1>
        <p className="text-[15px] text-ink/70">
          {me?.role === "broker"
            ? "Харилцагч болон борлуулалтын ажилтны илгээсэн бараа. Кодыг шалгаж батална."
            : "Хянуулахаар илгээсэн бараа. Кодыг хянаж батална."}
        </p>
      </div>

      <div className="flex items-center gap-3 text-sm">
        <span className="text-ink/70">
          {state.status === "done" && (
            <>
              <span className="tabular font-semibold text-ink">{state.rows.length}</span> бараа хянуулахаар хүлээж байна
              {resolved > 0 && <> · {resolved} бараа хянасан</>}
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

        {state.status === "done" && state.rows.length === 0 && (
          <div className="flex flex-col items-center gap-3 rounded-3xl bg-ink/[0.03] px-8 py-12 text-center">
            <CheckIcon className="size-6 text-brand" />
            <p className="text-[15px] text-ink/75">Хянах бараа алга.</p>
            <Link href="/" className="text-sm font-semibold text-brand underline-offset-4 hover:underline">
              Нэхэмжлэх рүү буцах
            </Link>
          </div>
        )}

        {state.status === "done" &&
          state.rows.map((d) => (
            <ReviewItem
              key={d.id}
              decision={d}
              mnByCode={mnByCode}
              onResolved={() => {
                setRows((rows) => rows.filter((r) => r.id !== d.id));
                setResolved((n) => n + 1);
              }}
            />
          ))}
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
    <article className="flex flex-col gap-4 rounded-3xl bg-ink/[0.03] p-5 md:p-6">
      <div className="flex flex-wrap items-start gap-3">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <p className="text-[17px] font-semibold">{d.description}</p>
          <p className="text-xs text-ink/60">
            {formatDate(d.created_at)}
            {d.created_by_name && (
              <>
                {" "}· илгээсэн <span className="font-semibold text-ink/80">{d.created_by_name}</span>
                {d.submitted_role && ` (${ROLE_INFO[d.submitted_role].label})`}
              </>
            )}{" "}
            · AI-ийн санал <span className="tabular font-semibold">{formatCode(d.suggested_code)}</span>
            {d.changed && (
              <>
                {" "}· сонгосон код <span className="tabular font-semibold">{formatCode(d.chosen_code)}</span>
              </>
            )}
          </p>
        </div>
        <span className="rounded-full bg-warn/10 px-2.5 py-1 text-xs font-semibold text-warn">
          {d.submitted_role ? checkerOf(d.submitted_role) : "Ахлах хянана"}
        </span>
        {d.reason && <p className="w-full text-sm text-ink/75">{d.reason}</p>}
      </div>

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
          {text && <p className="line-clamp-3 text-xs text-ink/60">{text.replaceAll(" > ", " › ")}</p>}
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
