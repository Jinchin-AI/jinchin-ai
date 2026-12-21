import type { Metadata } from "next";
import { Quote } from "@/components/quote";

export const metadata: Metadata = { title: "Үнийн санал" };

export default function Page() {
  return <Quote />;
}
