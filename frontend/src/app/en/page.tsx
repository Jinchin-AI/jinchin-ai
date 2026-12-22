import type { Metadata } from "next";
import { Landing } from "@/components/landing";

export const metadata: Metadata = {
  title: { absolute: "Jinchin AI: HS codes from your invoice" },
  description: "Finds the Mongolian 8-digit HS code of every product on an invoice, with taxes and requirements.",
  alternates: { languages: { mn: "/", en: "/en" } },
};

/** The start page in English. Everything behind it is in Mongolian. */
export default function HomeInEnglish() {
  return <Landing lang="en" />;
}
