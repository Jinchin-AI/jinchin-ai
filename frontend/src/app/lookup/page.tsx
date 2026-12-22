import { redirect } from "next/navigation";

// One product is now typed on the start page and goes through the same flow as an invoice.
export default function Page() {
  redirect("/");
}
