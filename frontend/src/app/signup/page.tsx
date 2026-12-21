import type { Metadata } from "next";
import { SignupForm } from "@/components/auth/auth-forms";

export const metadata: Metadata = { title: "Компани бүртгүүлэх" };

export default function Page() {
  return <SignupForm />;
}
