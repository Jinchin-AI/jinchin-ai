import type { Metadata } from "next";
import { Queue } from "@/components/queue";

export const metadata: Metadata = { title: "Хянах бараа" };

export default function Page() {
  return <Queue />;
}
