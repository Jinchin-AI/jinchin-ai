import type { Metadata } from "next";
import { Lookup } from "@/components/lookup";

export const metadata: Metadata = { title: "Нэг бараа" };

export default function Page() {
  return <Lookup />;
}
