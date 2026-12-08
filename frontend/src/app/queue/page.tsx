import type { Metadata } from "next";
import { Queue } from "@/components/queue";

export const metadata: Metadata = { title: "Хянах дараалал" };

export default function Page() {
  return <Queue />;
}
