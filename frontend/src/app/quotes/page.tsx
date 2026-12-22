import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Loading, PageHead, primary } from "@/components/dashboard/parts";
import { QuoteBoard } from "@/components/quote/board";
import { openWorkspace, requireUser } from "@/lib/server/auth";
import { listQuotes } from "@/lib/server/quotes-store";

export const metadata: Metadata = { title: "Үнийн санал" };

async function Quotes() {
  const me = await requireUser("quote");
  const { ws, name } = await openWorkspace(me);
  const quotes = await listQuotes(me, ws);
  return (
    <div className="flex w-full max-w-[1160px] flex-col gap-4">
      <PageHead title="Үнийн санал" of={name} lead="Компанийн гаргасан санал, харилцагчийн хариу.">
        <Link href="/quotes/new" className={primary}>
          Шинэ санал
        </Link>
      </PageHead>
      <QuoteBoard quotes={quotes} now={new Date().getTime()} />
    </div>
  );
}

export default function Page() {
  return (
    <Suspense fallback={<Loading />}>
      <Quotes />
    </Suspense>
  );
}
