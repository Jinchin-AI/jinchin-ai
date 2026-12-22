"use client";

import { useEffect, useId, useState, type ReactNode } from "react";
import type { CostSettings } from "@/lib/cost";
import { CURRENCIES, savedFx, todayFx, type Fx } from "@/lib/fx";
import { parseAmount } from "@/lib/money";
import { COUNTRY_OPTIONS } from "@/lib/origin";

export const NO_SETTINGS: CostSettings = { currency: null, fx: null, origin: null, certificate: false, freight: "" };

const field =
  "tabular w-full min-w-0 rounded-lg border bg-paper px-2.5 py-1.5 text-sm text-ink placeholder:text-ink/65 focus:border-brand focus:outline-2 focus:outline-brand/25";

/** The saved customs exchange rates at first, then today's when gaali.mn answers. */
/** The saved rates until today's arrive. */
export const useFx = (): Fx => useTodayFx() ?? savedFx;

/** Null until it is known which rates apply: today's, or the saved ones when gaali.mn does not answer. */
export function useTodayFx(): Fx | null {
  const [fx, setFx] = useState<Fx | null>(null);
  useEffect(() => {
    let alive = true;
    todayFx().then((f) => {
      if (alive) setFx(f);
    });
    return () => {
      alive = false;
    };
  }, []);
  return fx;
}

export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <label htmlFor={id} className="text-xs font-medium text-ink/70">
        {label}
      </label>
      {children(id)}
      {hint && <span className="text-[11px] leading-4 text-ink/65">{hint}</span>}
    </div>
  );
}

/** A number as the clerk types it. The border turns amber while it is not a number. */
export function NumberInput({ id, value, onChange, label, placeholder, required, className }: {
  id?: string;
  value: string;
  onChange: (v: string) => void;
  label?: string;
  placeholder?: string;
  required?: boolean;
  className?: string;
}) {
  const bad = value.trim() ? parseAmount(value) == null : !!required;
  return (
    <input
      id={id}
      aria-label={label}
      aria-invalid={bad || undefined}
      inputMode="decimal"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      className={`${className ?? field} ${bad ? "border-warn/60" : "border-ink/20"}`}
    />
  );
}

export function CurrencyField({ s, set, required }: { s: CostSettings; set: (patch: Partial<CostSettings>) => void; required?: boolean }) {
  return (
    <Field label="Валют">
      {(id) => (
        <select
          id={id}
          value={s.currency ?? ""}
          onChange={(e) => set({ currency: e.target.value || null, fx: null })}
          className={`${field} ${required && !s.currency ? "border-warn/60" : "border-ink/20"}`}
        >
          <option value="">Сонгоно уу</option>
          {CURRENCIES.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
      )}
    </Field>
  );
}

export function RateField({ s, set, fx }: { s: CostSettings; set: (patch: Partial<CostSettings>) => void; fx: Fx }) {
  const day = s.currency ? fx.rates[s.currency] : undefined;
  return (
    <Field label="Ханш, ₮" hint={s.fx == null ? `Гаалийн ханш, ${fx.date}` : "Таны оруулсан ханш"}>
      {(id) => (
        <NumberInput
          id={id}
          value={s.fx ?? (day != null ? day.toLocaleString("en-US") : "")}
          onChange={(v) => set({ fx: v })}
          required={!!s.currency}
        />
      )}
    </Field>
  );
}

export function OriginField({ value, onChange, label = "Гарал үүслийн улс", hint }: {
  value: string | null;
  onChange: (code: string | null) => void;
  label?: string;
  hint?: string;
}) {
  return (
    <Field label={label} hint={hint}>
      {(id) => (
        <select id={id} value={value ?? ""} onChange={(e) => onChange(e.target.value || null)} className={`${field} border-ink/20`}>
          <option value="">Тодорхойгүй</option>
          {COUNTRY_OPTIONS.map((c) => (
            <option key={c.code} value={c.code}>
              {c.name}
            </option>
          ))}
        </select>
      )}
    </Field>
  );
}

export function CertificateBox({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="inline-flex cursor-pointer items-center gap-2 text-sm">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="size-4 accent-brand" />
      Гарал үүслийн гэрчилгээтэй
    </label>
  );
}
