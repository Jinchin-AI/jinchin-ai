"use client";
// For staff: which shipment and whose goods an invoice is saved as. Prices are never part of what is saved.

import Link from "next/link";
import { useEffect, useState } from "react";
import { loadChoices, type Choices } from "@/lib/decisions";
import type { Target } from "@/lib/draft";
import { AlertIcon } from "../icons";
import { outline } from "./styles";

const INPUT = "w-full min-w-0 truncate rounded-xl border border-ink/20 bg-paper px-3 py-2 text-[15px] focus:border-brand focus:outline-2 focus:outline-brand/25";
const LABEL = "flex min-w-0 flex-col gap-1 text-xs font-medium text-ink/70";

export function SaveTarget({ target, setTarget, name, shipId, saved, busy, onSave }: {
  target: Target;
  setTarget: (t: Target) => void;
  /** The file's own name, unless another is written. */
  name: string;
  shipId: string | null;
  /** Registered already: where it went no longer changes, its codes and name still do. */
  saved: boolean;
  busy: boolean;
  onSave: () => void;
}) {
  const [choices, setChoices] = useState<Choices | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [again, setAgain] = useState(0);
  const [first] = useState(target.into);
  useEffect(() => {
    let alive = true;
    loadChoices(first).then(
      (c) => {
        if (!alive) return;
        setChoices(c);
        setError(null);
      },
      (e) => alive && setError(e instanceof Error ? e.message : String(e)),
    );
    return () => {
      alive = false;
    };
  }, [again, first]);
  const into = target.into ? choices?.ships.find((s) => s.id === target.into) : undefined;
  const gone = !!target.into && !!choices && !into;

  return (
    <section aria-label="Хаана хадгалах" className="flex flex-col gap-3 rounded-2xl border border-ink/10 bg-paper px-5 py-4">
      <div className="grid items-end gap-3 sm:grid-cols-[repeat(3,minmax(0,1fr))_auto]">
        <label className={LABEL}>
          Ачаа
          <select value={target.into ?? ""} disabled={saved || !choices} onChange={(e) => setTarget({ ...target, into: e.target.value || undefined })} className={INPUT}>
            <option value="">Шинэ ачаа</option>
            {target.into && !into && <option value={target.into}>Сонгосон ачаа</option>}
            {choices?.ships.filter((s) => s.id !== shipId).map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
                {s.client && ` · ${s.client}`}
              </option>
            ))}
          </select>
        </label>
        <label className={LABEL}>
          {target.into ? "Нэхэмжлэхийн нэр" : "Ачааны нэр"}
          <input value={target.name ?? name} maxLength={200} onChange={(e) => setTarget({ ...target, name: e.target.value })} className={INPUT} />
        </label>
        {target.into ? (
          <p className="flex min-w-0 flex-col gap-1 text-xs text-ink/70">
            <span className="font-medium">Харилцагч</span>
            <span className="truncate py-2 text-[15px] text-ink">{into?.client ?? "сонгоогүй"}</span>
          </p>
        ) : (
          <label className={LABEL}>
            Харилцагч
            <select value={target.clientId ?? ""} disabled={!choices} onChange={(e) => setTarget({ ...target, clientId: e.target.value || null })} className={INPUT}>
              <option value="">Сонгоогүй</option>
              {choices?.clients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <button type="button" onClick={onSave} disabled={busy || (gone && !saved)} className={`${outline} py-2.5 whitespace-nowrap`}>
          {busy ? "Хадгалж байна…" : saved ? "Дахин хадгалах" : target.into ? "Ачаанд нэмэх" : "Ачаа болгох"}
        </button>
      </div>
      {error && (
        <p role="alert" className="flex flex-wrap items-center gap-2 text-sm text-warn">
          <AlertIcon className="size-4 shrink-0" /> Ачааны жагсаалтыг ачаалж чадсангүй. {error}
          <button type="button" onClick={() => setAgain((n) => n + 1)} className="font-semibold underline underline-offset-4">
            Дахин оролдох
          </button>
        </p>
      )}
      {gone && !saved && <p role="alert" className="text-sm text-warn">Энэ ачаанд нэмэх боломжгүй: мэдүүлсэн, эсвэл өөр мэдүүлэгч хариуцсан. Өөр ачаа сонгоно уу.</p>}
      <p className="text-[13px] text-ink/65">
        {saved ? (
          <>
            Хадгалсан.{" "}
            <Link href={`/shipments/${target.into ?? shipId}`} className="font-semibold text-brand underline-offset-4 hover:underline">
              Ачааг нээх
            </Link>
          </>
        ) : (
          "Excel татахад ч энд хадгалагдана. Барааны нэр, код хадгалагдана, үнэ хадгалагдахгүй."
        )}
      </p>
    </section>
  );
}
