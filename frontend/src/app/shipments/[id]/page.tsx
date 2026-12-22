import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Timeline } from "@/components/dashboard/client";
import { AnswerForm, AskForm, MarkButton } from "@/components/dashboard/questions";
import { Card, Due, Empty, Item, List, Loading, PageHead, primary, quiet } from "@/components/dashboard/parts";
import { Checklist } from "@/components/dashboard/checklist";
import { Choice, DownloadCodes, DueForm, ReceivedButton, StatusChoice, TakeButton, WriteForm } from "@/components/dashboard/shipment-forms";
import { declarantsOf, shipTodos } from "@/lib/coordinate";
import { paperKey } from "@/lib/papers";
import { formatCode, formatNatCode, isNatOf } from "@/lib/hs";
import { can } from "@/lib/roles";
import { requireUser } from "@/lib/server/auth";
import { DecisionError } from "@/lib/server/decisions-store";
import { quoteOf } from "@/lib/server/quotes-store";
import { getShipment, listShipments } from "@/lib/server/shipments-store";
import { clientLabel, listUsers } from "@/lib/server/users";
import { asksClient, statusesFor, worksOn, type Activity } from "@/lib/shipment";
import { when } from "@/lib/when";
import { nextStep } from "@/lib/work";

export const metadata: Metadata = { title: "Ачаа" };

async function Shipment({ params }: Pick<PageProps<"/shipments/[id]">, "params">) {
  const me = await requireUser();
  const { id } = await params;
  const s = await getShipment(me, id).catch((e) => {
    if (e instanceof DecisionError && e.status === 404) notFound();
    throw e;
  });
  /** A declarant only reads a colleague's shipment. */
  const track = can(me.role, "track") && worksOn(me, s);
  const step = nextStep(s);
  const adds = track && can(me.role, "approve") && s.status !== "declared" && s.status !== "released";
  const short = s.items.filter((i) => !i.checking && !isNatOf(i.nat, i.code)).length;
  const codes = [s.checking > 0 && `${s.checking} код шалгаж байна`, short > 0 && `${short} барааны 8 оронтой код дутуу`].filter(Boolean).join(", ") || "бүх код бэлэн";
  const assign = can(me.role, "assign");
  const people = assign ? (await listUsers(me.companyId)).filter((u) => u.active) : [];
  const declarants = assign ? declarantsOf(people, await listShipments(me)) : [];
  const quote = await quoteOf(me, s.id);
  const now = new Date().getTime();
  /** A coordinator reads what waits for them, not what waits for the declarant. */
  const todos = me.role === "sales" ? shipTodos(s, now) : null;
  // Staff see the usual papers as a checklist; only the rest is listed on its own.
  const papers = s.messages.filter((m) => m.kind === "document" && (me.role === "client" || !paperKey(m.text)));
  const talk = s.messages.filter((m) => m.kind === "message");
  const questions = s.messages.filter((m) => m.kind === "question");
  const answersTo = (id: string) => s.messages.filter((m) => m.replyTo === id);
  const client = me.role === "client";
  const asks = client ? asksClient(s) : [];
  const openAbout = new Set(questions.flatMap((m) => (m.done || m.line === null ? [] : [m.line])));
  // Someone since closed or given another role still shows as the current choice.
  const options = (list: { id: string; name: string }[], id: string | null, name: string | null) => [
    { value: "", label: "Сонгоогүй" },
    ...list.map((u) => ({ value: u.id, label: u.name })),
    ...(id && !list.some((u) => u.id === id) ? [{ value: id, label: name ?? "" }] : []),
  ];

  return (
    <div className="flex w-full max-w-[1040px] flex-col gap-5">
      <Link href="/shipments" className="self-start text-sm font-semibold text-brand underline-offset-4 hover:underline">
        ← Ачаа
      </Link>
      <PageHead title={s.name} lead={`${s.products} бараа · ${codes} · ${when(s.updatedAt)}`}>
        {adds && (
          <Link href={`/invoice?ship=${s.id}`} className={quiet}>
            Нэхэмжлэх нэмэх
          </Link>
        )}
        <DownloadCodes name={s.name} items={s.items} />
      </PageHead>
      {me.role !== "client" && (
        <section aria-label="Дараагийн алхам" className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 rounded-3xl border border-ink/10 bg-paper px-5 py-4">
          <div className="min-w-0">
            <p className="text-[13px] text-ink/65">{track || !can(me, "track") ? "Дараагийн алхам" : `${s.assignedName ?? "Өөр мэдүүлэгч"} хариуцаж байна`}</p>
            {todos ? (
              <>
                <p className="text-[17px] font-semibold break-words">{todos[0]?.label ?? "Таныг хүлээж буй зүйл алга"}</p>
                {todos.slice(1).map((t) => (
                  <p key={t.label} className="text-sm break-words text-ink/75">
                    {t.label}
                  </p>
                ))}
                <p className="mt-1 text-[13px] text-ink/65">Мэдүүлэгч: {step.label}</p>
              </>
            ) : (
              <p className="text-[17px] font-semibold break-words">{step.label}</p>
            )}
            {!todos && step.inInvoice && <p className="text-[13px] text-ink/65">{s.createdBy === me.id ? "Нэхэмжлэхээ оруулсан хөтчөөсөө нээж, кодыг сонгоод дахин хадгална." : "Нэхэмжлэхийг оруулсан хүн кодыг сонгоод дахин хадгална."}</p>}
          </div>
          {step.inInvoice && s.createdBy === me.id && (
            <Link href={`/invoice?open=${s.id}`} className={primary}>
              Нэхэмжлэхийг нээх
            </Link>
          )}
          {track && can(me.role, "review") && step.href.startsWith("/queue") && (
            <Link href={step.href} className={primary}>
              {step.button}
            </Link>
          )}
        </section>
      )}
      {asks.length > 0 && (
        <section aria-labelledby="needs" className="flex flex-col gap-4 rounded-3xl border border-warn/40 bg-warn/[0.05] p-5">
          <h2 id="needs" className="text-lg font-bold">
            Танаас хэрэгтэй <span className="tabular text-warn">{asks.length}</span>
          </h2>
          <ul className={`grid gap-3 ${asks.length > 1 ? "lg:grid-cols-2" : ""}`}>
            {asks.map((n) => (
              <li key={n.id} id={`need-${n.id}`} className="flex scroll-mt-20 flex-col gap-3 rounded-2xl border border-ink/10 bg-paper p-4 target:border-warn">
                <div>
                  <p className="text-[13px] text-ink/65">{[n.kind === "question" ? "Асуулт" : "Бичиг баримт", n.about].filter(Boolean).join(" · ")}</p>
                  <p className="text-[15px] font-semibold break-words whitespace-pre-wrap">{n.text}</p>
                </div>
                <AnswerForm id={s.id} messageId={n.id} kind={n.kind} />
              </li>
            ))}
          </ul>
        </section>
      )}
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="flex min-w-0 flex-col gap-4 max-lg:order-2">
          <Card title="Бараа">
            <List>
              {s.items.map((i, k) => (
                <Item
                  key={k}
                  title={i.description}
                  href={i.decision && track ? `/queue?id=${i.decision}` : undefined}
                  detail={
                    <>
                      {i.invoice && <span className="block">{i.invoice}</span>}
                      {openAbout.has(k) ? <span className="text-warn">{client ? "Таны хариуг хүлээж байна" : "Харилцагчийн хариуг хүлээж байна"}</span> : i.checking ? <span className={client ? "" : "text-warn"}>{i.senior ? "Ахлах хянаж байна" : "Код шалгаж байна"}</span> : isNatOf(i.nat, i.code) ? undefined : <span className="text-warn">8 оронтой код дутуу</span>}
                    </>
                  }
                  end={<span className={`tabular ${i.checking ? "text-ink/65" : "font-semibold"}`}>{i.nat ? formatNatCode(i.nat) : formatCode(i.code)}</span>}
                />
              ))}
            </List>
          </Card>
          {(track || questions.length > 0) && (
            <Card title="Асуулт, хариулт" note={track ? "Код, ачааг тодруулахад харилцагчаас хэрэгтэй зүйл. Хариу иртэл ачаа хүлээгдэнэ." : undefined}>
              {questions.length > 0 && (
                <List>
                  {questions.map((m) => {
                    const answers = answersTo(m.id);
                    return (
                      <Item
                        key={m.id}
                        title={m.text}
                        detail={
                          <>
                            {[m.line !== null && s.items[m.line].description, m.by, when(m.at)].filter(Boolean).join(" · ")}
                            {answers.map((a) => (
                              <span key={a.id} className="mt-1.5 block rounded-xl bg-brand/[0.07] px-3 py-2 text-[15px] break-words whitespace-pre-wrap text-ink">
                                {a.text}
                                <span className="block text-xs text-ink/65">
                                  {a.by} · {when(a.at)}
                                </span>
                              </span>
                            ))}
                            {!m.done && <span className="block text-warn">Хариу хүлээж байна</span>}
                          </>
                        }
                        end={track && (can(me.role, "approve") || m.mine || m.line === null) && (!m.done ? <MarkButton id={s.id} messageId={m.id} what="close" /> : answers.some((a) => !a.done) && <MarkButton id={s.id} messageId={m.id} what="read" />)}
                      />
                    );
                  })}
                </List>
              )}
              {track && <AskForm id={s.id} items={s.items.map((i) => i.description)} />}
            </Card>
          )}
          <Card id="talk" title="Харилцаа" note={client ? "Мэдүүлэгч, зохицуулагч таны бичсэнийг харна." : "Харилцагч энд бичсэнийг харна."}>
            {talk.length === 0 ? (
              <Empty>Мессеж алга.</Empty>
            ) : (
              <ol className="flex flex-col gap-2">
                {talk.map((m) => (
                  <li key={m.id} className={`max-w-[85%] rounded-2xl px-4 py-2.5 ${m.mine ? "self-end bg-brand/10" : "self-start bg-ink/[0.05]"}`}>
                    <p className="text-xs text-ink/65">
                      {m.by} · {when(m.at)}
                    </p>
                    <p className="text-[15px] break-words whitespace-pre-wrap">{m.text}</p>
                  </li>
                ))}
              </ol>
            )}
            {(client || can(me, "track")) && <WriteForm id={s.id} label="Мессеж" button="Мессеж илгээх" />}
          </Card>
        </div>
        <div className="flex min-w-0 flex-col gap-4">
          <Card id="people" title="Явц">
            <Timeline s={s} />
            {track && <StatusChoice id={s.id} value={s.status} options={statusesFor(me.role, s.status)} />}
            {assign ? (
              <>
                <Choice id={s.id} field="assignee" label="Мэдүүлэгч" value={s.assignedTo ?? ""} options={options(declarants.map((p) => ({ id: p.id, name: `${p.name} · ${p.open} ачаа` })), s.assignedTo, s.assignedName)} />
                <Choice id={s.id} field="client" label="Харилцагч" value={s.clientId ?? ""} options={options(people.filter((u) => u.role === "client").map((u) => ({ id: u.id, name: clientLabel(u.clientName, u.name) ?? u.name })), s.clientId, s.clientName)} />
                <DueForm key={s.due ?? ""} id={s.id} value={s.due} />
                {s.due && s.status !== "released" && (
                  <p className="-mt-1 text-sm">
                    <Due s={s} now={now} />
                  </p>
                )}
              </>
            ) : (
              <>
                <p className="text-sm">
                  <span className="text-ink/65">Мэдүүлэгч:</span> {s.assignedName ?? "хуваарилаагүй"}
                </p>
                {!client && (
                  <p className="text-sm">
                    <span className="text-ink/65">Харилцагч:</span> {s.clientName ?? "сонгоогүй"}
                  </p>
                )}
                {s.due && (
                  <p className="text-sm">
                    <span className="text-ink/65">Дуусгах хугацаа:</span> <Due s={s} now={now} />
                  </p>
                )}
                {me.role === "broker" && !s.assignedTo && <TakeButton id={s.id} me={me.id} />}
              </>
            )}
            {quote && (
              <p className="text-sm">
                <span className="text-ink/65">Үнийн санал:</span>{" "}
                <Link href={`/quotes/${quote.id}`} className="font-semibold text-brand underline-offset-4 hover:underline">
                  {quote.number}
                </Link>
              </p>
            )}
          </Card>
          <Card id="papers" title="Бичиг баримт">
            {!client && <Checklist id={s.id} papers={s.papers} told={Object.fromEntries(s.messages.filter((m) => m.kind === "answer" && m.replyTo).map((m) => [m.replyTo, m.text]))} edit={track} client={!!s.clientName} />}
            {papers.length === 0 && !client ? null : papers.length === 0 ? (
              <Empty>Хүссэн бичиг баримт алга.</Empty>
            ) : (
              <List>
                {papers.map((m) => {
                  const told = m.done ? undefined : answersTo(m.id).findLast((a) => !a.done);
                  return (
                    <Item
                      key={m.id}
                      title={m.text}
                      detail={
                        m.done ? (
                          <span className="text-brand">Хүлээж авсан</span>
                        ) : told ? (
                          <>
                            {client ? "Илгээснээ мэдэгдсэн. Мэдүүлэгч шалгана" : "Харилцагч илгээсэн гэсэн"}
                            <span className="block text-ink">«{told.text}»</span>
                          </>
                        ) : (
                          <span className="text-warn">Дутуу</span>
                        )
                      }
                      end={
                        track && (
                          <span className="flex flex-wrap justify-end gap-1.5">
                            {told && <MarkButton id={s.id} messageId={m.id} what="absent" />}
                            <ReceivedButton id={s.id} messageId={m.id} done={m.done} />
                          </span>
                        )
                      }
                    />
                  );
                })}
              </List>
            )}
            {track && <WriteForm id={s.id} kind="document" label="Өөр бичиг баримт хүсэх" placeholder="Жишээ нь: чанарын гэрчилгээ" button="Хүсэх" />}
          </Card>
          {s.activity.length > 0 && (
            <Card title="Үйл явдал">
              <ol className="flex flex-col gap-3 text-sm">
                {s.activity.slice(0, 8).map((a) => (
                  <Event key={a.id} a={a} />
                ))}
              </ol>
              {s.activity.length > 8 && (
                <details>
                  <summary className="cursor-pointer text-sm font-semibold text-brand focus-visible:outline-2 focus-visible:outline-brand">Өмнөх {s.activity.length - 8}</summary>
                  <ol className="mt-3 flex flex-col gap-3 text-sm">
                    {s.activity.slice(8).map((a) => (
                      <Event key={a.id} a={a} />
                    ))}
                  </ol>
                </details>
              )}
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}

const Event = ({ a }: { a: Activity }) => (
  <li className="border-l-2 border-ink/10 pl-3">
    <p className="font-medium">{a.what}</p>
    {a.text && <p className="line-clamp-3 break-words text-ink/80">{a.text}</p>}
    <p className="text-xs text-ink/65">{[a.by, when(a.at)].filter(Boolean).join(" · ")}</p>
  </li>
);

export default function Page({ params }: PageProps<"/shipments/[id]">) {
  return (
    <Suspense fallback={<Loading />}>
      <Shipment params={params} />
    </Suspense>
  );
}
