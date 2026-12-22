import type { Metadata } from "next";
import { Suspense } from "react";
import { LoginForm } from "@/components/auth/auth-forms";

export const metadata: Metadata = { title: "Нэвтрэх" };

export default function Page() {
  return (
    <Suspense>
      <LoginForm demo={process.env.JINCHIN_DEMO_LOGIN === "1"} />
    </Suspense>
  );
}
