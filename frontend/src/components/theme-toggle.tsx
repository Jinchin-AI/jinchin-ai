"use client";

import { useSyncExternalStore } from "react";

type Theme = "light" | "dark";
const KEY = "jinchin-theme";
const EVENT = "jinchin-theme";

/** Runs in <head> before paint so a saved choice never flashes the wrong theme. */
export const THEME_SCRIPT = `try{var t=localStorage.getItem("${KEY}");if(t==="dark"||t==="light")document.documentElement.dataset.theme=t}catch(e){}`;

function current(): Theme {
  const t = document.documentElement.dataset.theme;
  if (t === "dark" || t === "light") return t;
  return matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function subscribe(onChange: () => void) {
  const mq = matchMedia("(prefers-color-scheme: dark)");
  mq.addEventListener("change", onChange);
  window.addEventListener(EVENT, onChange);
  return () => {
    mq.removeEventListener("change", onChange);
    window.removeEventListener(EVENT, onChange);
  };
}

export function ThemeToggle() {
  const theme = useSyncExternalStore(subscribe, current, () => null);
  const dark = theme === "dark";

  function set(next: Theme) {
    document.documentElement.dataset.theme = next;
    try {
      localStorage.setItem(KEY, next);
    } catch {}
    window.dispatchEvent(new Event(EVENT));
  }

  const side = "relative flex h-7 w-[34px] items-center justify-center rounded-full text-ink focus-visible:outline-2 focus-visible:outline-brand";
  return (
    <div role="group" aria-label="Өнгөний горим" className="relative flex rounded-full bg-ink/[0.06] p-[3px] shadow-[inset_0_0_0_1px_var(--line)]">
      <span
        aria-hidden
        className={`absolute top-[3px] left-[3px] h-7 w-[34px] rounded-full bg-paper shadow-[0_1px_3px_rgb(0_0_0/0.14)] transition-transform duration-500 ease-[var(--ease-spring)] ${
          dark ? "translate-x-[34px]" : ""
        } ${theme === null ? "opacity-0" : ""}`}
      />
      <button type="button" onClick={() => set("light")} aria-pressed={theme === "light"} aria-label="Цайвар" title="Цайвар" className={side}>
        <svg viewBox="0 0 24 24" className="size-[15px]" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden>
          <circle cx="12" cy="12" r="4.2" />
          <path d="M12 2.5v2M12 19.5v2M4.6 4.6l1.4 1.4M18 18l1.4 1.4M2.5 12h2M19.5 12h2M4.6 19.4L6 18M18 6l1.4-1.4" />
        </svg>
      </button>
      <button type="button" onClick={() => set("dark")} aria-pressed={dark} aria-label="Бараан" title="Бараан" className={side}>
        <svg viewBox="0 0 24 24" className="size-[14px]" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden>
          <path d="M20 14.6A8.2 8.2 0 1 1 9.4 4a6.6 6.6 0 0 0 10.6 10.6z" />
        </svg>
      </button>
    </div>
  );
}
