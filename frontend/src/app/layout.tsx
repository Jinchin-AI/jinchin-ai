import type { Metadata } from "next";
import { Inter } from "next/font/google";
import Script from "next/script";
import { Suspense } from "react";
import { SameUser } from "@/components/same-user";
import { SideNav } from "@/components/side-nav";
import { TopBar } from "@/components/top-bar";
import { BOOT_SCRIPT } from "@/lib/boot";
import { currentUser, openWorkspace } from "@/lib/server/auth";
import { listClients } from "@/lib/server/users";
import "./globals.css";

/** The top bar for whoever is signed in; streams in after the static shell. */
async function SessionTopBar() {
  const u = await currentUser();
  // Staff of a brokerage with client companies can switch workspace; a client user's is fixed and named.
  const clients = u && u.role !== "client" ? await listClients(u.companyId) : [];
  const ws = u && clients.length > 0 ? (await openWorkspace(u)).ws : null;
  return (
    <>
      <SameUser id={u?.id ?? null} />
      <TopBar guest={!u} user={u && { name: u.name, role: u.role, admin: u.admin, companyName: u.companyName, clientName: u.clientName }} workspaces={ws && { clients, current: ws.kind === "client" ? ws.id : ws.kind }} />
    </>
  );
}

/** The menu of the signed-in role, on wide screens. */
async function SessionSideNav() {
  const u = await currentUser();
  return u && <SideNav who={{ role: u.role, admin: u.admin }} />;
}

// cyrillic-ext carries the Mongolian letters Ө ө Ү ү; opsz draws large headings tighter.
const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin", "cyrillic", "cyrillic-ext"],
  axes: ["opsz"],
});

export const metadata: Metadata = {
  title: { default: "Жинчин AI: барааны БТКУС код", template: "%s · Жинчин" },
  description: "Нэхэмжлэхийн бараа бүрийн 8 оронтой БТКУС кодыг олж өгнө.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="mn" className={`${inter.variable} h-full antialiased`} suppressHydrationWarning>
      <body className="flex min-h-full flex-col font-sans">
        <Script id="boot" strategy="beforeInteractive">
          {BOOT_SCRIPT}
        </Script>
        <Suspense fallback={<TopBar user={null} />}>
          <SessionTopBar />
        </Suspense>
        <div className="flex w-full flex-1">
          <Suspense>
            <SessionSideNav />
          </Suspense>
          <main className="flex min-w-0 flex-1 flex-col items-center overflow-x-clip px-4 py-8 sm:px-6">{children}</main>
        </div>
      </body>
    </html>
  );
}
