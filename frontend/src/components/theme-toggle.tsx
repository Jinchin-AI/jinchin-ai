"use client";

import { useSyncExternalStore } from "react";
import { THEME_KEY as KEY } from "@/lib/boot";

type Theme = "light" | "dark";
const EVENT = "jinchin-theme";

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

/** The theme on screen; null on the server, which does not know it. */
export const useTheme = () => useSyncExternalStore(subscribe, current, () => null);

export function ThemeToggle() {
  const theme = useTheme();
  const dark = theme === "dark";

  function flip() {
    const next: Theme = current() === "dark" ? "light" : "dark";
    try {
      localStorage.setItem(KEY, next);
    } catch {}
    const apply = () => {
      document.documentElement.dataset.theme = next;
      window.dispatchEvent(new Event(EVENT));
    };
    // The whole page fades from one theme to the other (globals.css); at once where that is not supported or not wanted.
    if (!document.startViewTransition || matchMedia("(prefers-reduced-motion: reduce)").matches) return apply();
    // A second click during the fade ends it early, which rejects `ready`: nothing to handle.
    document.startViewTransition(apply).ready.catch(() => {});
  }

  // The drawings fill their boxes differently: these sizes and lines make the sun, the moon and the account icon look alike.
  const half = "relative flex size-[30px] items-center justify-center transition-colors";
  return (
    <button
      type="button"
      role="switch"
      aria-checked={dark}
      aria-label="Бараан горим"
      title={dark ? "Цайвар болгох" : "Бараан болгох"}
      onClick={flip}
      className="relative flex shrink-0 cursor-pointer rounded-full bg-ink/[0.06] p-0.5 text-ink shadow-[inset_0_0_0_1px_var(--line)] outline-offset-2 transition-colors hover:bg-ink/10 focus-visible:outline-2 focus-visible:outline-brand pointer-coarse:after:absolute pointer-coarse:after:-inset-2"
    >
      <span
        aria-hidden
        className={`absolute top-0.5 left-0.5 size-[30px] rounded-full bg-paper shadow-[0_1px_3px_rgb(0_0_0/0.14)] transition-transform duration-500 ease-[var(--ease-spring)] ${
          dark ? "translate-x-[30px]" : ""
        } ${theme === null ? "opacity-0" : ""}`}
      />
      <span className={`${half} ${dark ? "text-ink/65" : ""}`}>
        <svg viewBox="-0.8 -0.8 25.6 25.6" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
          <circle cx="12" cy="12" r="4.2" />
          <path d="M12 2.5v2M12 19.5v2M4.6 4.6l1.4 1.4M18 18l1.4 1.4M2.5 12h2M19.5 12h2M4.6 19.4L6 18M18 6l1.4-1.4" />
        </svg>
      </span>
      <span className={`${half} ${dark ? "" : "text-ink/65"}`}>
        <svg viewBox="0.4 -0.4 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinejoin="round" aria-hidden>
          <path d="M20 14.6A8.2 8.2 0 1 1 9.4 4a6.6 6.6 0 0 0 10.6 10.6z" />
        </svg>
      </span>
    </button>
  );
}
