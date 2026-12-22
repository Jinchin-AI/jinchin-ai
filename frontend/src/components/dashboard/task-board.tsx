"use client";
// The coordinator's day in one list: every shipment and quote that waits for them, what for, and one button.

import Link from "next/link";
import { useState } from "react";
import { TODO_KINDS, type Declarant, type Task, type TodoKind } from "@/lib/coordinate";
import { dueText, shortDay } from "@/lib/due";
import { waited } from "@/lib/when";
import { quiet } from "./parts";
import { AssignSelect } from "./shipment-forms";

const FEW = 12;
const LABEL: Record<TodoKind, string> = { late: "Хугацаа тулсан", reply: "Хариу өгөх", setup: "Хуваарилах", papers: "Бичиг баримт", quote: "Үнийн санал" };
/** Where on the shipment's page it is done. */
const PLACE: Record<TodoKind, string> = { late: "", reply: "#talk", setup: "#people", papers: "#papers", quote: "" };

export function TaskBoard({ tasks, declarants, now }: { tasks: Task[]; declarants: Declarant[]; now: number }) {
  const [only, setOnly] = useState<TodoKind | null>(null);
  const [all, setAll] = useState(false);
  const list = only ? tasks.filter((t) => t.todos.some((d) => d.kind === only)) : tasks;
  const views = [{ id: null, label: "Бүгд", n: tasks.length }, ...TODO_KINDS.map((id) => ({ id, label: LABEL[id], n: tasks.filter((t) => t.todos.some((d) => d.kind === id)).length }))];
  return (
    <section aria-label="Хийх ажил" className="flex min-w-0 flex-col gap-3 lg:col-span-2">
      <div role="radiogroup" aria-label="Ажлыг шүүх" className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        {views.map((v) => (
          <button key={v.id ?? "all"} type="button" role="radio" aria-checked={v.id === only} onClick={() => setOnly(v.id)} className={`flex flex-col justify-between gap-0.5 rounded-2xl border px-4 py-3 text-left focus-visible:outline-2 focus-visible:outline-brand ${v.id === only ? "border-brand bg-paper" : "border-transparent bg-ink/[0.03] hover:bg-ink/[0.06]"}`}>
            <span className="text-xs text-ink/70">{v.label}</span>
            <span className={`tabular text-2xl font-bold ${v.id === "late" && v.n > 0 ? "text-warn" : ""}`}>{v.n}</span>
          </button>
        ))}
      </div>
      <div className="overflow-hidden rounded-3xl border border-ink/10 bg-paper">
        {list.length === 0 ? (
          <p className="px-5 py-8 text-sm text-ink/65">{tasks.length === 0 ? "Таныг хүлээж буй ажил алга." : "Ийм ажил алга."}</p>
        ) : (
          <table aria-label="Хийх ажил, яаралтай нь эхэндээ" className="w-full text-left text-sm max-md:block">
            <thead className="text-xs text-ink/70 max-md:sr-only">
              <tr>
                {["Ачаа, санал", "Хийх зүйл", "Хугацаа", "Мэдүүлэгч"].map((h) => (
                  <th key={h} scope="col" className="px-3 py-2.5 font-medium whitespace-nowrap first:pl-5">
                    {h}
                  </th>
                ))}
                <th scope="col" className="py-2.5 pr-5 pl-3">
                  <span className="sr-only">Үйлдэл</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ink/10 border-t border-ink/10 max-md:block max-md:border-t-0">
              {(all ? list : list.slice(0, FEW)).map((t) => {
                // A chosen filter also chooses what the button does.
                const first = t.todos.find((d) => d.kind === only) ?? t.todos[0];
                const late = t.todos.some((d) => d.kind === "late");
                return (
                  <tr key={t.id} className="align-top max-md:flex max-md:flex-col max-md:gap-2 max-md:px-4 max-md:py-4">
                    <th scope="row" className="px-3 py-3 font-normal first:pl-5 max-md:p-0 max-md:first:pl-0 md:max-w-[260px]">
                      <Link href={t.href} className="text-[15px] font-semibold break-words underline-offset-4 hover:text-brand hover:underline focus-visible:outline-2 focus-visible:outline-brand">
                        {t.name}
                      </Link>
                      <span className="block text-[13px] text-ink/65">
                        {t.what === "quote" ? "Үнийн санал · " : ""}
                        {t.client ?? "харилцагчгүй"} · {waited(t.since, now)}
                      </span>
                    </th>
                    <td className="px-3 py-3 max-md:p-0">
                      <ul className="flex flex-col gap-0.5">
                        {[first, ...t.todos.filter((d) => d !== first)].map((d) => (
                          <li key={d.label} className={d === first ? "line-clamp-2 font-medium break-words" : "line-clamp-1 text-[13px] break-words text-ink/65"}>
                            {d.label}
                          </li>
                        ))}
                      </ul>
                    </td>
                    <td className={`px-3 py-3 whitespace-nowrap max-md:p-0 ${late ? "font-semibold text-warn" : "text-ink/70"} ${t.due ? "" : "max-md:hidden"}`}>
                      {t.due && (
                        <>
                          <span className="tabular">{shortDay(t.due)}</span> <span className="text-[13px] md:block">{dueText(t.due, now)}</span>
                        </>
                      )}
                    </td>
                    <td className={`px-3 py-3 max-md:p-0 ${t.unassigned ? "" : "max-md:hidden"}`}>{t.unassigned && <AssignSelect id={t.id} name={t.name} value="" people={declarants} />}</td>
                    <td className="py-3 pr-5 pl-3 text-right max-md:p-0 max-md:text-left">
                      <Link href={t.href + (t.what === "ship" ? PLACE[first.kind] : "")} aria-label={`${first.button}: ${t.name}`} className={`${quiet} inline-block whitespace-nowrap`}>
                        {first.button}
                      </Link>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-ink/10 px-5 py-3 text-sm font-semibold text-brand">
          {!all && list.length > FEW && (
            <button type="button" onClick={() => setAll(true)} className="underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-brand">
              Бүх {list.length} ажлыг харах
            </button>
          )}
          <Link href="/shipments" className="ml-auto underline-offset-4 hover:underline">
            Бүх ачаа
          </Link>
          <Link href="/quotes" className="underline-offset-4 hover:underline">
            Бүх санал
          </Link>
        </div>
      </div>
    </section>
  );
}
