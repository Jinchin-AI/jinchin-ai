import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Card, Loading, primary } from "@/components/dashboard/parts";
import { Quote } from "@/components/quote";
import { ConvertForm, QuoteButtons } from "@/components/quote/actions";
import { QuoteTag } from "@/components/quote/board";
import { QuoteSheet } from "@/components/quote/sheet";
import { declarantsOf } from "@/lib/coordinate";
import { addDays, dueText } from "@/lib/due";
import { can } from "@/lib/roles";
import { requireUser } from "@/lib/server/auth";
import { getCompany } from "@/lib/server/company-store";
import { DecisionError } from "@/lib/server/decisions-store";
import { getQuote, mayChange, quoteClients } from "@/lib/server/quotes-store";
import { listShipments } from "@/lib/server/shipments-store";
import { listUsers } from "@/lib/server/users";
import { ubDay } from "@/lib/when";

export const metadata: Metadata = { title: "Үнийн санал" };

async function Saved({ params }: Pick<PageProps<"/quotes/[id]">, "params">) {
  const me = await requireUser("quote");
  const { id } = await params;
  const q = await getQuote(me, id).catch((e) => {
    if (e instanceof DecisionError && e.status === 404) notFound();
    throw e;
  });
  const now = new Date().getTime();
  const change = mayChange(me, q);
  const [company, clients] = await Promise.all([getCompany(me.companyId), quoteClients(me)]);
  if (q.status === "draft" && change) return <Quote me={me} company={company} clients={clients} now={now} quote={q} />;
  const converts = q.status === "accepted" && !q.shipmentId && can(me.role, "customers") && can(me.role, "assign");
  const declarants = converts ? declarantsOf(await listUsers(me.companyId), await listShipments(me)) : [];
  const issued = q.issuedOn ?? ubDay(Date.parse(q.createdAt));
  return (
    <div className="flex w-full max-w-[1040px] flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3 print:hidden">
        <div>
          <Link href="/quotes" className="text-sm font-semibold text-brand underline-offset-4 hover:underline">
            ← Үнийн санал
          </Link>
          <h1 className="tabular mt-3 text-[28px] leading-tight font-bold tracking-[-0.02em]">{q.number}</h1>
          <p className="mt-1.5 flex flex-wrap items-center gap-2 text-sm text-ink/70">
            <QuoteTag q={q} now={now} />
            {q.status === "sent" && q.validUntil && `Хүчинтэй хугацаа: ${dueText(q.validUntil, now).toLowerCase()}`}
          </p>
        </div>
        {q.status !== "draft" && <QuoteButtons id={q.id} status={q.status} change={change} made={!!q.shipmentId} />}
      </div>
      {q.shipmentId && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-ink/10 bg-paper px-5 py-4 print:hidden">
          <p className="text-[15px] font-semibold">Энэ саналаас ачаа үүсгэсэн.</p>
          <Link href={`/shipments/${q.shipmentId}`} className={primary}>
            Ачааг нээх
          </Link>
        </div>
      )}
      {converts && (
        <div className="print:hidden">
          <Card title="Ачаа үүсгэх" note="Бараа, код ачаанд шилжиж, кодыг шалгуулахаар илгээнэ. Үнэ ачаанд орохгүй, саналдаа үлдэнэ.">
            <ConvertForm id={q.id} client={q.clientId} clients={clients} declarants={declarants} />
          </Card>
        </div>
      )}
      <QuoteSheet seller={{ name: company.name, regNo: null, phone: null, email: null, address: null, terms: null }} client={q.clientName} number={q.number} date={issued} until={q.validUntil ?? addDays(issued, q.days)} by={q.createdByName} sheet={q.sheet} />
    </div>
  );
}

export default function Page({ params }: PageProps<"/quotes/[id]">) {
  return (
    <Suspense fallback={<Loading />}>
      <Saved params={params} />
    </Suspense>
  );
}
