"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { logout } from "@/app/login/actions";
import { COPY } from "@/lib/landing-copy";
import { canOpen, HOME, queueLabel, ROLE_INFO, type Role } from "@/lib/roles";
import { ServerStatus } from "./server-status";
import { ThemeToggle } from "./theme-toggle";
import { WorkspaceSwitch, type Workspaces } from "./workspace-switch";

const NAV = [
  { href: "/invoice", label: "Нэхэмжлэх", short: "Нэхэмжлэх" },
  { href: "/quote", label: "Үнийн санал", short: "Санал" },
  { href: "/queue", label: "Хянах бараа", short: "Хянах" },
  { href: "/history", label: "Түүх", short: "Түүх" },
  { href: "/users", label: "Хэрэглэгчид", short: "Хүмүүс" },
] as const;

export type BarUser = { name: string; role: Role; companyName: string; clientName?: string | null } | null;

function UserMenu({ user }: { user: NonNullable<BarUser> }) {
  return (
    <details className="group relative">
      <summary
        className="flex cursor-pointer list-none items-center gap-1 rounded-full bg-ink/[0.06] p-1 text-sm transition-colors hover:bg-ink/10 focus-visible:outline-2 focus-visible:outline-brand [&::-webkit-details-marker]:hidden"
        aria-label={`${user.name}, ${ROLE_INFO[user.role].label}`}
      >
        <svg viewBox="0 0 24 24" className="m-1.5 size-4 text-ink/70" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden>
          <circle cx="12" cy="8.5" r="3.5" />
          <path d="M5 19.5c1.2-3.3 3.8-5 7-5s5.8 1.7 7 5" />
        </svg>
        <span className="hidden max-w-[9rem] truncate pr-2.5 font-medium 2xl:inline">{user.name}</span>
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

/** The bar of a visitor: the start page's sections and the way in. `guest` is known to be signed out; without it, the bar while the session is read. */
export function VisitorBar({ guest = false }: { guest?: boolean }) {
  return (
    <header className="site-bar sticky top-0 z-40 flex h-[var(--top)] items-center gap-2 border-b border-line bg-[var(--bar)] px-3.5 backdrop-blur-xl backdrop-saturate-150">
      <Link href="/" className="rounded-lg px-1.5 text-base font-semibold tracking-[-0.01em] whitespace-nowrap focus-visible:outline-2 focus-visible:outline-brand">
        Жинчин AI
      </Link>
      {guest && <SectionLinks />}
      <div className="ml-auto flex shrink-0 items-center gap-2">
        <ThemeToggle />
        {guest && <VisitorLinks />}
      </div>
    </header>
  );
}

function SectionLinks() {
  const path = usePathname();
  if (path !== "/" && path !== "/en") return null;
  const t = COPY[path === "/en" ? "en" : "mn"].nav;
  return (
    <nav aria-label={path === "/en" ? "Sections" : "Хэсгүүд"} className="absolute left-1/2 hidden -translate-x-1/2 items-center gap-1 lg:flex">
      {(["how", "features", "product", "research"] as const).map((id) => (
        <a key={id} href={`#${id}`} className="rounded-full px-3.5 py-2 text-sm font-medium text-ink/75 transition-colors hover:bg-ink/[0.06] hover:text-ink focus-visible:outline-2 focus-visible:outline-brand max-xl:last:hidden">
          {t[id]}
        </a>
      ))}
    </nav>
  );
}

function VisitorLinks() {
  const path = usePathname();
  if (path === "/login") return null;
  return (
    <Link href="/login" className="flex h-[34px] items-center rounded-full bg-ink/[0.06] px-4 text-sm font-medium transition-colors hover:bg-ink/10 focus-visible:outline-2 focus-visible:outline-brand">
      {COPY[path === "/en" ? "en" : "mn"].nav.login}
    </Link>
  );
}

export function TopBar({ user, workspaces = null }: { user: BarUser; workspaces?: Workspaces | null }) {
  const pathname = usePathname();
  // The role's own start page comes first; the review page is named for what it holds for this role.
  const open = user ? NAV.filter((n) => canOpen(user.role, n.href)).map((n) => (n.href === "/queue" ? { ...n, ...queueLabel(user.role) } : n)) : [];
  const home = user ? HOME[user.role] : "/";
  const nav = [...open.filter((n) => n.href === home), ...open.filter((n) => n.href !== home)];

  return (
    <header className="sticky top-0 z-40 border-b border-line bg-[var(--bar)] backdrop-blur-xl backdrop-saturate-150">
      <div className="mx-auto flex w-full max-w-[1280px] flex-wrap items-center gap-2 px-4 py-2.5 sm:px-6">
      <div className="flex min-w-0 flex-1 items-center gap-2.5">
        <Link href={home} className="flex items-center">
          <span className="text-[15px] font-semibold tracking-[-0.01em] whitespace-nowrap">Жинчин AI</span>
        </Link>
        {/* Whose work is open: a client company's people share one workspace; staff can open each. */}
        {(workspaces || user?.clientName) && <span aria-hidden className="text-ink/25">/</span>}
        {workspaces ? (
          <WorkspaceSwitch ws={workspaces} />
        ) : (
          user?.clientName && <span className="truncate text-sm font-medium text-ink/70">{user.clientName}</span>
        )}
      </div>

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
