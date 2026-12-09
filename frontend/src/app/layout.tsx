import type { Metadata } from "next";
import { Manrope } from "next/font/google";
import { TopBar } from "@/components/top-bar";
import "./globals.css";

// cyrillic-ext carries the Mongolian letters Ө ө Ү ү.
const manrope = Manrope({
  variable: "--font-manrope",
  subsets: ["latin", "cyrillic", "cyrillic-ext"],
});

export const metadata: Metadata = {
  title: { default: "Жинчин AI — нэхэмжлэхийн БТКУС код", template: "%s · Жинчин AI" },
  description: "Нэхэмжлэхийн бараа бүрт гаалийн мэдүүлэгт бичих 8 оронтой БТКУС кодыг санал болгоно.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="mn" className={`${manrope.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col font-sans">
        <TopBar />
        <main className="flex flex-1 flex-col items-center px-6 py-8">{children}</main>
      </body>
    </html>
  );
}
