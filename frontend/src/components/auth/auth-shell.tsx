"use client";
// The page around every way in: the form on the left, the start page's globe on the right. On narrow screens the form alone.

import { ArrowLeft, Eye, EyeOff, LoaderCircle, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { useId, useState, type ReactNode } from "react";
import { HeroGlobe } from "../landing/hero-globe";
import { ThemeToggle } from "../theme-toggle";

const FOCUS = "outline-offset-2 focus-visible:outline-2 focus-visible:outline-brand";
export const INPUT =
  "h-12 w-full rounded-xl border border-line bg-paper px-4 text-[16px] transition-[border-color,box-shadow] placeholder:text-muted/75 hover:border-ink/25 focus:border-brand focus:shadow-[0_0_0_3px_color-mix(in_srgb,var(--brand)_20%,transparent)] focus:outline-none read-only:text-muted aria-invalid:border-warn";
const WIDE = `flex h-12 w-full items-center justify-center gap-2 rounded-xl px-5 text-[16px] font-semibold transition-colors ${FOCUS}`;
export const BUTTON = `${WIDE} cursor-pointer bg-brand text-on-brand hover:bg-brand-strong disabled:cursor-wait disabled:opacity-75`;
export const SECOND = `${WIDE} border border-line hover:border-ink/25 hover:bg-paper`;
export const LINK = `rounded font-semibold text-brand-strong underline-offset-4 hover:underline ${FOCUS}`;

/** The same action, but a lost connection is told in the form instead of breaking the page. */
export function safely<S extends { error?: string } | undefined>(action: (s: S, f: FormData) => Promise<S>) {
  return async (state: Awaited<S>, form: FormData): Promise<S> => {
    try {
      return await action(state, form);
    } catch (e) {
      // A redirect also arrives as an error: Next.js needs to see it.
      unstable_rethrow(e);
      const typed = { ...Object.fromEntries(form), password: undefined };
      return { ...typed, values: typed, error: "Сервертэй холбогдож чадсангүй. Интернэтээ шалгаад дахин оролдоно уу." } as unknown as S;
    }
  };
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="flex flex-col gap-2 text-sm font-medium">
      {label}
      {children}
      {hint && <span className="text-[13px] font-normal text-ink/65">{hint}</span>}
    </label>
  );
}

/** `fresh`: a new password is being chosen. `aside`: at the right end of the label's line. */
export function PasswordInput({ label, fresh, aside, invalid }: { label: string; fresh?: boolean; aside?: ReactNode; invalid?: boolean }) {
  const id = useId();
  const [shown, setShown] = useState(false);
  const Icon = shown ? EyeOff : Eye;
  return (
    <div className="flex flex-col gap-2 text-sm">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
        <label htmlFor={id} className="font-medium">
          {label}
        </label>
        {aside}
      </div>
      <div className="relative">
        <input id={id} name="password" type={shown ? "text" : "password"} required minLength={fresh ? 8 : undefined} autoComplete={fresh ? "new-password" : "current-password"} autoCapitalize="none" spellCheck={false} aria-invalid={invalid || undefined} aria-describedby={fresh ? `${id}-hint` : undefined} className={`${INPUT} pr-12`} />
        <button type="button" onClick={() => setShown(!shown)} aria-pressed={shown} aria-label="Нууц үг харуулах" title={shown ? "Нуух" : "Харуулах"} className="absolute inset-y-0.5 right-0.5 flex w-11 cursor-pointer items-center justify-center rounded-[10px] text-muted transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-brand">
          <Icon className="size-[18px]" aria-hidden />
        </button>
      </div>
      {fresh && (
        <span id={`${id}-hint`} className="text-[13px] text-muted">
          Дор хаяж 8 тэмдэгт
        </span>
      )}
    </div>
  );
}

export function ErrorLine({ state }: { state: { error?: string } | undefined }) {
  return (
    <p role="alert" className={state?.error ? "flex items-start gap-2.5 rounded-xl bg-warn/10 px-3.5 py-3 text-sm leading-snug text-warn" : "sr-only"}>
      {state?.error && <TriangleAlert className="mt-px size-4 shrink-0" aria-hidden />}
      {state?.error}
    </p>
  );
}

export function Submit({ pending, busy, children }: { pending: boolean; busy: string; children: ReactNode }) {
  return (
    <button type="submit" disabled={pending} className={BUTTON}>
      {pending && <LoaderCircle className="size-[18px] motion-safe:animate-spin" aria-hidden />}
      {pending ? busy : children}
    </button>
  );
}

export function AuthShell({ title, lead, children, foot }: { title: string; lead: string; children: ReactNode; foot: ReactNode }) {
  return (
    // Edge to edge: takes back the padding that the layout gives every page.
    <div data-auth className="-mx-4 -my-8 grid min-h-svh w-[calc(100%+2rem)] flex-1 sm:-mx-6 sm:w-[calc(100%+3rem)] lg:grid-cols-2">
      <div className="flex flex-col px-5 py-5 sm:px-8">
        <div className="flex h-10 items-center justify-between">
          <Link href="/" className={`-ml-2 flex h-10 items-center gap-2 rounded-lg px-2 text-[15px] font-medium text-muted transition-colors hover:text-ink ${FOCUS}`}>
            <ArrowLeft className="size-[18px]" aria-hidden />
            Нүүр хуудас
          </Link>
          <ThemeToggle />
        </div>
        <div className="anim-rise m-auto flex w-full max-w-[400px] flex-col gap-8 py-10">
          <div>
            <p className="text-[17px] font-bold tracking-[-0.02em] text-brand-strong">Жинчин AI</p>
            <h1 className="mt-5 text-[32px] leading-tight font-bold tracking-[-0.035em] text-balance sm:text-[36px]">{title}</h1>
            <p className="mt-2.5 text-[16px] leading-relaxed text-muted">{lead}</p>
          </div>
          {children}
          <p className="text-[15px] text-muted">{foot}</p>
        </div>
      </div>

      <div aria-hidden className="sticky top-0 hidden h-svh overflow-hidden bg-[var(--scene)] lg:block">
        <p className="relative z-10 p-12 text-[clamp(34px,3.6vw,56px)] leading-[1.1] font-bold tracking-[-0.045em] xl:p-16">
          Ухаалаг гааль.
          <span className="block text-brand-strong">Хялбар худалдаа.</span>
        </p>
        {/* Larger than the column and cut off by its corner: seen from closer than on the start page. */}
        <div className="absolute top-[16%] -right-[34%] -left-[10%] h-[118%]">
          <HeroGlobe view="close" />
        </div>
      </div>
    </div>
  );
}
