import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { EditCustomer, InviteButton } from "@/components/dashboard/customer-forms";
import { Card, Due, Empty, Item, List, Loading, PageHead, primary, StatusTag } from "@/components/dashboard/parts";
import { QuoteTag } from "@/components/quote/board";
import { quoteTodos, shipTodos } from "@/lib/coordinate";
import { mnt } from "@/lib/money";
import { requireUser } from "@/lib/server/auth";
import { getCustomer } from "@/lib/server/customers-store";
import { listQuotes } from "@/lib/server/quotes-store";
import { listShipments } from "@/lib/server/shipments-store";
import { when } from "@/lib/when";

export const metadata: Metadata = { title: "Харилцагч" };

async function One({ params }: Pick<PageProps<"/customers/[id]">, "params">) {
  const me = await requireUser("customers");
  const { id } = await params;
  const c = await getCustomer(me, id);
  if (!c) notFound();
  const [ships, quotes] = await Promise.all([listShipments(me).then((l) => l.filter((s) => s.clientId === id)), listQuotes(me).then((l) => l.filter((q) => q.clientId === id))]);
  const now = new Date().getTime();
  const open = ships.filter((s) => s.status !== "released");
  const done = ships.filter((s) => s.status === "released");
  const ship = (s: (typeof ships)[number]) => {
    const todo = shipTodos(s, now)[0];
    return (
      <Item
        key={s.id}
        href={`/shipments/${s.id}`}
        title={s.name}
        detail={
          <>
            {`${s.products} бараа · ${s.assignedName ?? "мэдүүлэгчгүй"}`}
            {todo && <span className="block text-warn">{todo.label}</span>}
          </>
        }
        end={
          <span className="flex flex-col items-end gap-1">
            <StatusTag status={s.status} />
            {s.status !== "released" && <Due s={s} now={now} />}
          </span>
        }
      />
    );
  };
  return (
    <div className="flex w-full max-w-[1040px] flex-col gap-5">
      <Link href="/customers" className="self-start text-sm font-semibold text-brand underline-offset-4 hover:underline">
        ← Харилцагчид
      </Link>
      <PageHead title={c.name} lead={[c.company !== c.name && c.company, c.contact, c.phone, c.email].filter(Boolean).join(" · ")}>
        {c.active && (
          <Link href={`/quotes/new?client=${c.id}`} className={primary}>
            Үнийн санал гаргах
          </Link>
        )}
      </PageHead>
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="flex min-w-0 flex-col gap-4">
          <Card title="Нээлттэй ачаа">
            {open.length === 0 ? <Empty>Нээлттэй ачаа алга.</Empty> : <List>{open.map(ship)}</List>}
            {done.length > 0 && (
              <details>
                <summary className="cursor-pointer text-sm font-semibold text-brand focus-visible:outline-2 focus-visible:outline-brand">Дууссан {done.length} ачаа</summary>
                <div className="mt-3">
                  <List>{done.map(ship)}</List>
                </div>
              </details>
            )}
          </Card>
          <Card title="Үнийн санал">
            {quotes.length === 0 ? (
              <Empty>Үнийн санал алга.</Empty>
            ) : (
              <List>
                {quotes.map((q) => (
                  <Item
                    key={q.id}
                    href={`/quotes/${q.id}`}
                    title={q.number}
                    detail={
                      <>
                        {[q.total > 0 && mnt(q.total), `${q.products} бараа`, when(q.updatedAt, now)].filter(Boolean).join(" · ")}
                        {quoteTodos(q, now).map((t) => (
                          <span key={t.label} className="block text-warn">
                            {t.label}
                          </span>
                        ))}
                      </>
                    }
                    end={<QuoteTag q={q} now={now} />}
                  />
                ))}
              </List>
            )}
          </Card>
        </div>
        <div className="flex min-w-0 flex-col gap-4">
          <Card title="Мэдээлэл">
            <EditCustomer c={c} />
          </Card>
          <Card title="Нэвтрэх эрх">
            <p className="text-sm text-ink/70">
              {!c.active ? "Хаалттай. Админ «Хэрэглэгчид» хэсгээс нээнэ." : c.joined ? "Идэвхтэй. Нууц үгээ мартсан бол админ шинэ холбоос үүсгэнэ." : "Харилцагч хараахан нэвтэрч үзээгүй. Холбоосыг нь дахин илгээж болно."}
            </p>
            {c.active && !c.joined && <InviteButton id={c.id} />}
          </Card>
        </div>
      </div>
    </div>
  );
}

export default function Page({ params }: PageProps<"/customers/[id]">) {
  return (
    <Suspense fallback={<Loading />}>
      <One params={params} />
    </Suspense>
  );
}
