"use client";

import { useEffect } from "react";
import { primary } from "@/components/dashboard/parts";

/** A page that could not be made. The menu stays, so the person can go on elsewhere. */
export default function PageError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => console.error(error), [error]);
  const digest = error instanceof Error && "digest" in error ? String(error.digest) : null;
  return (
    <div role="alert" className="flex w-full max-w-[560px] flex-col items-start gap-3 rounded-3xl border border-ink/10 bg-paper p-6">
      <h1 className="text-xl font-bold">Хуудсыг ачаалж чадсангүй</h1>
      <p className="text-[15px] text-ink/70">Дахин оролдоно уу. Давтагдвал админдаа алдааны дугаарыг хэлнэ үү.</p>
      {digest && <p className="tabular text-sm text-ink/65">Алдааны дугаар: {digest}</p>}
      <button type="button" onClick={() => retry()} className={primary}>
        Дахин оролдох
      </button>
    </div>
  );
}
