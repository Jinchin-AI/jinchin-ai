// The old address of the quote page.
import { redirect } from "next/navigation";

export default function Page() {
  redirect("/quotes/new");
}
