"use client";
// The role's menu: a sidebar that folds to icons on wide screens, a drawer on narrow ones.
// Widths are in rem: with a larger browser text size the menu must grow with its labels.
import { Menu, PanelLeft, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { NAV_KEY as KEY } from "@/lib/boot";
import { isActive, navFor } from "@/lib/nav";
import type { Who } from "@/lib/roles";
import { NavIcon } from "./nav-icon";

const folded = () => document.documentElement.dataset.nav === "mini";
function subscribe(onChange: () => void) {
  window.addEventListener(KEY, onChange);
  return () => window.removeEventListener(KEY, onChange);
}
const useFolded = () => useSyncExternalStore(subscribe, folded, () => false);

function fold(next: boolean) {
  if (next) document.documentElement.dataset.nav = "mini";
  else delete document.documentElement.dataset.nav;
  try {
    localStorage.setItem(KEY, next ? "mini" : "full");
  } catch {}
  window.dispatchEvent(new Event(KEY));
}

function Links({ who, onGo }: { who: Who; onGo?: () => void }) {
  const pathname = usePathname();
  const mini = useFolded();
  return (
    <ul className="flex min-h-full flex-col gap-0.5">
      {navFor(who).map(({ href, label }) => {
        const active = isActive(pathname, href);
        return (
          <li key={href} className="last:mt-auto last:border-t last:border-line last:pt-2">
            <Link
              href={href}
              onClick={onGo}
              title={mini ? label : undefined}
              aria-current={active ? "page" : undefined}
              className={`flex h-9 items-center gap-2.5 rounded-lg px-2.5 text-sm pointer-coarse:h-11 whitespace-nowrap focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand ${
                active ? "bg-ink/[0.07] font-semibold text-ink" : "text-ink/70 hover:bg-ink/[0.04] hover:text-ink"
              }`}
            >
              <NavIcon href={href} />
              <span className="min-w-0 truncate lg:mini:sr-only">{label}</span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

export function SideNav({ who }: { who: Who }) {
  return (
    <nav
      id="side-nav"
      aria-label="Үндсэн цэс"
      className="sticky top-[var(--top)] hidden h-[calc(100svh-var(--top))] w-56 shrink-0 overflow-x-hidden overflow-y-auto border-r border-line p-3 transition-[width] duration-200 ease-[var(--ease-out)] lg:block lg:mini:w-[calc(3.75rem+1px)]"
    >
      <Links who={who} />
    </nav>
  );
}

const BUTTON = "relative size-8 shrink-0 items-center justify-center rounded-lg pointer-coarse:after:absolute pointer-coarse:after:-inset-1.5 text-ink/70 hover:bg-ink/[0.06] hover:text-ink focus-visible:outline-2 focus-visible:outline-brand";

/** The button at the start of the top bar: folds the sidebar, or opens the drawer where there is no sidebar. */
export function MenuButton({ who }: { who: Who }) {
  const mini = useFolded();
  const drawer = useRef<HTMLDialogElement>(null);
  const close = () => drawer.current?.close();

  // A phone turned sideways or a widened window has the sidebar: an open drawer must not keep blocking the page.
  useEffect(() => {
    const wide = matchMedia("(min-width: 64rem)");
    wide.addEventListener("change", close);
    return () => wide.removeEventListener("change", close);
  }, []);

  const name = mini ? "Цэс дэлгэх" : "Цэс хураах";
  return (
    <>
      <button type="button" onClick={() => fold(!mini)} aria-expanded={!mini} aria-controls="side-nav" aria-label={name} title={name} className={`hidden lg:flex ${BUTTON}`}>
        <PanelLeft className="size-4" strokeWidth={1.75} aria-hidden />
      </button>
      <button type="button" onClick={() => drawer.current?.showModal()} aria-haspopup="dialog" aria-label="Цэс нээх" className={`flex lg:hidden ${BUTTON}`}>
        <Menu className="size-4" strokeWidth={1.75} aria-hidden />
      </button>
      <dialog
        ref={drawer}
        aria-label="Цэс"
        // A click on the dark area lands on the dialog itself.
        onClick={(e) => e.target === e.currentTarget && close()}
        className="anim-drawer m-0 h-dvh max-h-none w-[17rem] max-w-[85vw] border-r border-line bg-page text-ink backdrop:bg-black/40"
      >
        <div className="flex h-full flex-col">
          <div className="flex h-[var(--top)] shrink-0 items-center justify-between pr-2 pl-6">
            <span className="text-[15px] font-semibold">Жинчин AI</span>
            <button type="button" onClick={close} aria-label="Цэс хаах" className={`flex ${BUTTON}`}>
              <X className="size-4" strokeWidth={1.75} aria-hidden />
            </button>
          </div>
          <nav aria-label="Үндсэн цэс" className="min-h-0 flex-1 overflow-y-auto p-3">
            <Links who={who} onGo={close} />
          </nav>
        </div>
      </dialog>
    </>
  );
}
