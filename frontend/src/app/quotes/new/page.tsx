import type { Metadata } from "next";
import { Suspense } from "react";
import { Loading } from "@/components/dashboard/parts";
import { Quote } from "@/components/quote";
import { openWorkspace, requireUser } from "@/lib/server/auth";
import { getCompany } from "@/lib/server/company-store";
import { DecisionError } from "@/lib/server/decisions-store";
import { getQuote, quoteClients } from "@/lib/server/quotes-store";

export const metadata: Metadata = { title: "Шинэ үнийн санал" };

async function New({ searchParams }: Pick<PageProps<"/quotes/new">, "searchParams">) {
  const me = await requireUser("quote");
  const { client, copy } = await searchParams;
  const [company, clients, from] = await Promise.all([
    getCompany(me.companyId),
    quoteClients(me),
    typeof copy === "string"
      ? getQuote(me, copy).catch((e) => {
          if (e instanceof DecisionError) return undefined;
          throw e;
        })
      : undefined,
  ]);
  // In a client company's workspace with one person, the quote is for them.
  const { ws } = await openWorkspace(me);
  const here = ws.kind === "client" ? await quoteClients(me, ws) : [];
  const chosen = typeof client === "string" ? client : here.length === 1 ? here[0].id : undefined;
  return <Quote key={`${chosen}-${copy}`} me={me} company={company} clients={clients} now={new Date().getTime()} clientId={chosen} copy={from} />;
}

export default function Page({ searchParams }: PageProps<"/quotes/new">) {
  return (
    <Suspense fallback={<Loading />}>
      <New searchParams={searchParams} />
    </Suspense>
  );
}
