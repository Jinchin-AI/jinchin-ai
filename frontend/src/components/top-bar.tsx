"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { logout } from "@/app/login/actions";
import { canOpen, HOME, queueLabel, ROLE_INFO, type Role } from "@/lib/roles";
import { ServerStatus } from "./server-status";
import { ThemeToggle } from "./theme-toggle";

const NAV = [
  { href: "/", label: "Нэхэмжлэх", short: "Нэхэмжлэх" },
  { href: "/lookup", label: "Нэг бараа", short: "Нэг бараа" },
  { href: "/quote", label: "Үнийн санал", short: "Санал" },
  { href: "/queue", label: "Хянах бараа", short: "Хянах" },
  { href: "/history", label: "Түүх", short: "Түүх" },
  { href: "/users", label: "Хэрэглэгчид", short: "Хүмүүс" },
] as const;

export type BarUser = { name: string; role: Role; companyName: string } | null;

function UserMenu({ user }: { user: NonNullable<BarUser> }) {
  const initial = user.name.trim().charAt(0).toUpperCase() || "?";
  return (
    <details className="group relative">
      <summary
        className="flex cursor-pointer list-none items-center gap-2 rounded-full bg-ink/[0.06] py-1 pl-1 pr-3 text-sm transition-colors hover:bg-ink/10 focus-visible:outline-2 focus-visible:outline-brand [&::-webkit-details-marker]:hidden"
        aria-label={`${user.name}, ${ROLE_INFO[user.role].label}`}
      >
        <span className="flex size-7 items-center justify-center rounded-full bg-paper text-[13px] font-bold shadow-[inset_0_0_0_1px_var(--line)]" aria-hidden>
          {initial}
        </span>
        <span className="hidden max-w-[9rem] truncate font-medium 2xl:inline">{user.name}</span>
      </summary>
      <div className="anim-rise absolute right-0 z-30 mt-2 w-64 rounded-[20px] bg-paper p-4 shadow-[var(--shadow-lift)] ring-1 ring-line">
        <p className="truncate font-semibold">{user.name}</p>
        <p className="text-sm text-brand">{ROLE_INFO[user.role].label}</p>
        <p className="mt-1 truncate text-sm text-ink/60">{user.companyName}</p>
        <form action={logout} className="mt-3 border-t border-ink/10 pt-3">
          <button type="submit" className="w-full rounded-full border border-ink/15 px-3 py-2 text-sm hover:border-brand hover:text-brand">
            Гарах
          </button>
        </form>
      </div>
    </details>
  );
}

export function TopBar({ user }: { user: BarUser }) {
  const pathname = usePathname();
  // The role's own start page comes first; the review page is named for what it holds for this role.
  const open = user ? NAV.filter((n) => canOpen(user.role, n.href)).map((n) => (n.href === "/queue" ? { ...n, ...queueLabel(user.role) } : n)) : [];
  const home = user ? HOME[user.role] : "/";
  const nav = [...open.filter((n) => n.href === home), ...open.filter((n) => n.href !== home)];

  return (
    <header className="sticky top-0 z-40 border-b border-line bg-[var(--bar)] backdrop-blur-xl backdrop-saturate-150">
      <div className="mx-auto flex w-full max-w-[1280px] flex-wrap items-center gap-2 px-4 py-2.5 sm:px-6">
      <Link href={home} className="flex flex-1 items-center gap-2.5">
        <span className="flex size-6 items-center justify-center rounded-[7px] bg-ink text-[13px] font-bold text-page" aria-hidden>
          Ж
        </span>
        <span className="text-[15px] font-semibold tracking-[-0.01em] whitespace-nowrap">Жинчин AI</span>
      </Link>

      {nav.length > 0 && (
        <nav
          aria-label="Үндсэн цэс"
          className="relative order-last -mx-2 flex w-[calc(100%+1rem)] items-center justify-between overflow-x-auto whitespace-nowrap sm:justify-start sm:gap-2 lg:order-none lg:mx-0 lg:w-auto"
        >
          {nav.map(({ href, label, short }) => {
            const active = pathname === href;
            return (
              <Link
                key={href}
                href={href}
                aria-current={active ? "page" : undefined}
                className={`rounded-full px-2 py-2 text-[13px] min-[400px]:px-3 sm:px-4 sm:text-sm focus-visible:outline-2 focus-visible:outline-brand ${
                  active ? "bg-ink/[0.07] font-semibold text-ink" : "text-ink/65 hover:text-ink"
                }`}
              >
                <span aria-hidden className="sm:hidden lg:inline xl:hidden">
                  {short}
                </span>
                <span className="sr-only sm:not-sr-only lg:sr-only xl:not-sr-only">{label}</span>
              </Link>
            );
          })}
        </nav>
      )}

      <div className="flex flex-1 items-center justify-end gap-2">
        {user && <ServerStatus />}
        <ThemeToggle />
        {user && <UserMenu user={user} />}
      </div>
      </div>
    </header>
  );
}
