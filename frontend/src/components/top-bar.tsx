"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ServerStatus } from "./server-status";
import { ThemeToggle } from "./theme-toggle";

const NAV = [
  { href: "/", label: "Нэхэмжлэх", on: ["/", "/lookup"] },
  { href: "/history", label: "Түүх", on: ["/history", "/queue"] },
];

export function TopBar() {
  const pathname = usePathname();

  return (
    <header className="flex items-center gap-2 px-4 py-4 sm:px-6 md:px-10">
      <Link href="/" className="flex flex-1 items-center gap-2.5">
        <span className="flex size-7 items-center justify-center rounded-full bg-brand text-sm font-bold text-on-brand" aria-hidden>
          Ж
        </span>
        <span className="text-base font-bold max-[430px]:sr-only">Жинчин AI</span>
      </Link>

      <nav
        aria-label="Үндсэн цэс"
        className="flex items-center whitespace-nowrap sm:gap-2"
      >
        {NAV.map(({ href, label, on }) => {
          const active = on.includes(pathname);
          return (
            <Link
              key={href}
              href={href}
              aria-current={active ? "page" : undefined}
              className={`rounded-full px-2 py-2 text-[13px] min-[400px]:px-3 sm:px-4 sm:text-sm focus-visible:outline-2 focus-visible:outline-brand ${
                active ? "bg-brand/10 font-semibold text-brand" : "text-ink/70 hover:bg-ink/5 hover:text-ink"
              }`}
            >
              {label}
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
