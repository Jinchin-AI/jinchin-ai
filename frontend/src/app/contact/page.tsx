import type { Metadata } from "next";
import { DemoRequestForm } from "@/components/auth/demo-request-form";

export const metadata: Metadata = { title: "Бидэнтэй холбогдох" };

export default function Page() {
  return <DemoRequestForm tryNow={process.env.JINCHIN_DEMO_LOGIN === "1"} />;
}
