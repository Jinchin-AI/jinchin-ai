import type { Metadata } from "next";
import { Landing } from "@/components/landing";

export const metadata: Metadata = { alternates: { languages: { mn: "/", en: "/en" } } };

/** The public start page. Someone signed in never sees it: proxy.ts sends them to their role's own page. */
export default function Home() {
  return <Landing lang="mn" />;
}
