import type { Metadata } from "next";
import { Invoice } from "@/components/invoice";

export const metadata: Metadata = { title: "Нэхэмжлэх оруулах" };

export default function Page() {
  return <Invoice />;
}
