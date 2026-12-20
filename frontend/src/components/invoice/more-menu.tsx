import { useState } from "react";

export type MenuItem = { label: string; run: () => void; off?: boolean };

/** The things a clerk rarely needs, behind one small button. */
export function MoreMenu({ items }: { items: MenuItem[] }) {
  const [open, setOpen] = useState(false);
  return (
    <div
      className="relative"
      onBlur={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setOpen(false)}
      onKeyDown={(e) => e.key === "Escape" && setOpen(false)}
    >
      <button
        type="button"
        aria-label="Бусад үйлдэл"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex size-10 items-center justify-center rounded-full text-ink/65 hover:bg-ink/5 hover:text-ink focus-visible:outline-2 focus-visible:outline-brand"
      >
        <svg viewBox="0 0 24 24" className="size-5" fill="currentColor" aria-hidden>
          <circle cx="5" cy="12" r="1.8" />
          <circle cx="12" cy="12" r="1.8" />
          <circle cx="19" cy="12" r="1.8" />
        </svg>
      </button>
      {open && (
        <ul className="anim-fade-in absolute right-0 z-20 mt-1 w-64 rounded-2xl border border-ink/10 bg-paper p-1.5 shadow-lg">
          {items.map((it) => (
            <li key={it.label}>
              <button
                type="button"
                disabled={it.off}
                onClick={() => {
                  setOpen(false);
                  it.run();
                }}
                className="w-full rounded-xl px-3.5 py-2.5 text-left text-sm hover:bg-ink/5 focus-visible:outline-2 focus-visible:outline-brand disabled:opacity-40"
              >
                {it.label}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
