import { Plus } from "lucide-react";
import type { ReactNode } from "react";

/** A row that opens. Of the rows with the same `name`, one is open at a time. Works before any script has loaded. */
export function Fold({ head, children, name, open }: { head: ReactNode; children: ReactNode; name?: string; open?: boolean }) {
  return (
    <details name={name} open={open} className="fold group border-t border-ink/20">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-5 rounded-lg py-6 outline-offset-2 transition-colors hover:text-brand-strong focus-visible:outline-2 focus-visible:outline-brand sm:py-7 [&::-webkit-details-marker]:hidden">
        <h3 className="flex flex-1">{head}</h3>
        <span aria-hidden className="flex size-10 shrink-0 items-center justify-center rounded-full bg-ink/[0.07] transition-transform duration-500 ease-[var(--ease-spring)] group-open:rotate-45">
          <Plus className="size-5" />
        </span>
      </summary>
      {children}
    </details>
  );
}
