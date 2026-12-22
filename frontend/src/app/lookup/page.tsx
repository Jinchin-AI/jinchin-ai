import { redirect } from "next/navigation";

// One product is now typed on the invoice page and goes through the same flow as an invoice.
export default function Page() {
  redirect("/invoice");
}
