"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ServerStatus } from "./server-status";
import { ThemeToggle } from "./theme-toggle";

const NAV = [
  { href: "/", label: "Нэхэмжлэх", short: "Нэхэмжлэх" },
  { href: "/lookup", label: "Нэг бараа", short: "Нэг бараа" },
  { href: "/queue", label: "Ахлахад илгээсэн", short: "Ахлах" },
  { href: "/history", label: "Түүх", short: "Түүх" },
] as const;

export function TopBar() {
  const pathname = usePathname();

  return (
    <header className="flex flex-wrap items-center gap-2 px-4 py-4 sm:px-6 md:px-10">
      <Link href="/" className="flex flex-1 items-center gap-2.5">
        <span className="flex size-7 items-center justify-center rounded-full bg-brand text-sm font-bold text-on-brand" aria-hidden>
          Ж
        </span>
        <span className="text-base font-bold">Жинчин AI</span>
      </Link>

      <nav
        aria-label="Үндсэн цэс"
        className="relative order-last -mx-2 flex w-[calc(100%+1rem)] items-center justify-between overflow-x-auto whitespace-nowrap sm:justify-start sm:gap-2 md:order-none md:mx-0 md:w-auto"
      >
        {NAV.map(({ href, label, short }) => {
          const active = pathname === href;
          return (
            <Link
              key={href}
              href={href}
              aria-current={active ? "page" : undefined}
              className={`rounded-full px-2 py-2 text-[13px] min-[400px]:px-3 sm:px-4 sm:text-sm focus-visible:outline-2 focus-visible:outline-brand ${
                active ? "bg-brand/10 font-semibold text-brand" : "text-ink/70 hover:bg-ink/5 hover:text-ink"
              }`}
            >
              <span aria-hidden className="sm:hidden">
                {short}
              </span>
              <span className="sr-only sm:not-sr-only">{label}</span>
            </Link>
          );
        })}
      </nav>

      <div className="flex flex-1 items-center justify-end gap-2">
        <ServerStatus />
        <ThemeToggle />
      </div>
    </header>
  );
}
