import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { DemoRoles } from "@/components/auth/demo-roles";
import { demoRoles } from "@/lib/demo";

export const metadata: Metadata = { title: "Туршилтын орчин" };

/** Without the one-click demo there is nothing to choose here: a person has to be asked. */
export default function Page() {
  if (process.env.JINCHIN_DEMO_LOGIN !== "1") redirect("/contact");
  return <DemoRoles roles={demoRoles(process.env.NODE_ENV === "development")} />;
}
