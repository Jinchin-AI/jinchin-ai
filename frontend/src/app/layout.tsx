import type { Metadata } from "next";
import { Inter } from "next/font/google";
import Script from "next/script";
import { THEME_SCRIPT } from "@/components/theme-toggle";
import { Suspense } from "react";
import { TopBar } from "@/components/top-bar";
import { cookies } from "next/headers";
import { currentUser, WS_COOKIE } from "@/lib/server/auth";
import { listClients } from "@/lib/server/users";
import "./globals.css";

/** The top bar for whoever is signed in; streams in after the static shell. */
async function SessionTopBar() {
  const u = await currentUser();
  // Staff of a brokerage with client companies can switch workspace; a client user's is fixed and named.
  const clients = u && u.role !== "client" ? await listClients(u.companyId) : [];
  const asked = (await cookies()).get(WS_COOKIE)?.value ?? "all";
  const current = asked === "own" || clients.some((c) => c.id === asked) ? asked : "all";
  return (
    <TopBar
      user={u && { name: u.name, role: u.role, companyName: u.companyName, clientName: u.clientName }}
      workspaces={clients.length > 0 ? { clients, current } : null}
    />
  );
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
        <Script id="theme" strategy="beforeInteractive">
          {THEME_SCRIPT}
        </Script>
        <Suspense fallback={<TopBar user={null} />}>
          <SessionTopBar />
        </Suspense>
        <main className="flex flex-1 flex-col items-center px-4 py-8 sm:px-6">{children}</main>
      </body>
    </html>
  );
}
