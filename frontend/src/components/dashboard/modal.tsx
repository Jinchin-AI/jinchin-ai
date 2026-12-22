"use client";

import { X } from "lucide-react";
import { useEffect, useId, useRef, type ReactNode } from "react";

/** A dialog over the page. It is mounted when it opens; closing it, also with Escape, calls `onClose`. */
export function Modal({ title, lead, busy, onClose, children }: { title: string; lead?: ReactNode; /** Something is being saved: it cannot be closed now. */ busy?: boolean; onClose: () => void; children: ReactNode }) {
  const box = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const el = box.current;
    if (!el || el.open) return;
    el.showModal();
    // Not the close button, where the browser would start.
    el.querySelector<HTMLElement>("[data-focus]")?.focus();
  }, []);
  return (
    <dialog ref={box} onClose={onClose} onCancel={(e) => busy && e.preventDefault()} aria-labelledby={id} className="m-auto max-h-[calc(100dvh-2rem)] w-[min(600px,calc(100vw-2rem))] overflow-y-auto rounded-3xl bg-paper p-5 text-ink backdrop:bg-black/50 sm:p-6">
      <div className="mb-4 flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h2 id={id} className="text-xl font-bold break-words">
            {title}
          </h2>
          {lead && <p className="mt-1 text-sm break-words text-ink/65">{lead}</p>}
        </div>
        <button type="button" disabled={busy} onClick={() => box.current?.close()} aria-label="Хаах" className="flex size-9 shrink-0 items-center justify-center rounded-full text-ink/70 hover:bg-ink/[0.06] focus-visible:outline-2 focus-visible:outline-brand disabled:opacity-50">
          <X className="size-4" aria-hidden />
        </button>
      </div>
      {children}
    </dialog>
  );
}
