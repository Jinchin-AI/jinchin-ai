"use client";

import { User } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { logout } from "@/app/login/actions";
import { COPY } from "@/lib/landing-copy";
import { homeOf, roleLabel, type Role } from "@/lib/roles";
import { MenuButton } from "./side-nav";
import { ServerStatus } from "./server-status";
import { ThemeToggle } from "./theme-toggle";
import { WorkspaceSwitch, type Workspaces } from "./workspace-switch";

export type BarUser = { name: string; role: Role; admin: boolean; companyName: string; clientName?: string | null } | null;

function UserMenu({ user }: { user: NonNullable<BarUser> }) {
  return (
    <details className="group relative">
      <summary
        className="flex cursor-pointer list-none items-center relative gap-1 rounded-full bg-ink/[0.06] text-sm pointer-coarse:after:absolute pointer-coarse:after:-inset-2 transition-colors hover:bg-ink/10 focus-visible:outline-2 focus-visible:outline-brand [&::-webkit-details-marker]:hidden"
        aria-label={`${user.name}, ${roleLabel(user)}`}
      >
        <User className="m-2.5 size-4 text-ink/80" strokeWidth={1.9} aria-hidden />
        <span className="hidden max-w-[9rem] truncate pr-2.5 font-medium 2xl:inline">{user.name}</span>
      </summary>
      <div className="anim-rise absolute right-0 z-30 mt-2 w-64 rounded-[20px] bg-paper p-4 shadow-[var(--shadow-lift)] ring-1 ring-line">
        <p className="truncate font-semibold">{user.name}</p>
        <p className="text-sm text-brand">{roleLabel(user)}</p>
        <p className="mt-1 truncate text-sm text-ink/65">{user.companyName}</p>
        {user.clientName && <p className="truncate text-sm text-ink/65">{user.clientName}</p>}
        <Link href="/account" className="mt-3 block rounded-full border border-ink/15 px-3 py-2 text-center text-sm hover:border-brand hover:text-brand">
          Тохиргоо
        </Link>
        <form action={logout} className="mt-2">
          <button type="submit" className="w-full rounded-full border border-ink/15 px-3 py-2 text-sm hover:border-brand hover:text-brand">
            Гарах
          </button>
        </form>
      </div>
    </details>
  );
}

/** On the start page only: its sections, in the middle of the bar. */
function SectionLinks() {
  const path = usePathname();
  if (path !== "/" && path !== "/en") return null;
  const t = COPY[path === "/en" ? "en" : "mn"].nav;
  return (
    <nav aria-label={path === "/en" ? "Sections" : "Хэсгүүд"} className="absolute left-1/2 hidden -translate-x-1/2 items-center gap-1 lg:flex">
      {(["how", "features", "product", "research"] as const).map((id) => (
        <a key={id} href={`#${id}`} className="rounded-full px-3.5 py-2 text-sm font-medium max-xl:last:hidden text-ink/75 transition-colors hover:bg-ink/[0.06] hover:text-ink focus-visible:outline-2 focus-visible:outline-brand">
          {t[id]}
        </a>
      ))}
    </nav>
  );
}

/** The way in, for a visitor; the login page itself needs no link to it. */
function VisitorLinks() {
  const path = usePathname();
  if (path === "/login") return null;
  return (
    <Link href="/login" className="flex h-[34px] items-center rounded-full bg-ink/[0.06] px-4 text-sm font-medium transition-colors hover:bg-ink/10 focus-visible:outline-2 focus-visible:outline-brand">
      {COPY[path === "/en" ? "en" : "mn"].nav.login}
    </Link>
  );
}

/** One line. Also the static fallback while the session is read, so only `guest` (known to be signed out) may read the address. */
export function TopBar({ user, guest = false, workspaces = null }: { user: BarUser; guest?: boolean; workspaces?: Workspaces | null }) {
  return (
    <header className="site-bar sticky top-0 z-40 flex h-[var(--top)] items-center gap-2 border-b border-line bg-[var(--bar)] px-3.5 backdrop-blur-xl backdrop-saturate-150">
      {user && <MenuButton who={user} />}
      <Link href={user ? homeOf(user.role) : "/"} className={`rounded-lg px-1.5 text-base font-semibold tracking-[-0.01em] whitespace-nowrap focus-visible:outline-2 focus-visible:outline-brand ${workspaces || user?.clientName ? "max-[480px]:sr-only" : ""}`}>
        Жинчин AI
      </Link>
      {user && <span className="hidden min-w-0 truncate border-l border-ink/15 pl-3 text-sm text-ink/65 md:block">{user.companyName}</span>}
      {/* Whose work is open: a client company's people share one workspace; staff can open each. */}
      {workspaces ? <WorkspaceSwitch key={workspaces.current} ws={workspaces} /> : user?.clientName && <span className="min-w-0 truncate border-l border-ink/15 pl-3 text-sm font-medium text-ink/75">{user.clientName}</span>}
      {guest && <SectionLinks />}
      <div className="ml-auto flex shrink-0 items-center gap-2">
        {user && <ServerStatus />}
        <ThemeToggle />
        {user && <UserMenu user={user} />}
        {guest && <VisitorLinks />}
      </div>
    </header>
  );
}
