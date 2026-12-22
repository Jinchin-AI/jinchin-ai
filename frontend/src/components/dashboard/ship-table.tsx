"use client";
// Shipments as work: what each needs next, whose it is, and one button that opens the place where it is done.

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import type { Declarant } from "@/lib/coordinate";
import { dueState } from "@/lib/due";
import { isShipmentStatus, SHIPMENT_LABEL, SHIPMENT_STATUSES, worksOn, type ShipmentSummary } from "@/lib/shipment";
import { when } from "@/lib/when";
import { byWork, nextStep } from "@/lib/work";
import { Due, quiet, StatusTag } from "./parts";
import { AssignSelect, TakeButton } from "./shipment-forms";

export type Viewer = { id: string; role: string; /** May check codes. */ review: boolean };

const CHIP = "rounded-full px-3.5 py-1.5 text-sm focus-visible:outline-2 focus-visible:outline-brand";
const FIELD = "rounded-full border border-ink/20 bg-paper px-4 py-2 text-sm focus:border-brand focus:outline-2 focus:outline-brand/25";
/** Columns that need a wide screen; the short table has room for them sooner. */
const ROOM = { full: "md:max-[1439px]:hidden", short: "md:max-xl:hidden" };
const DOT = { act: "bg-warn", wait: "bg-ink/30", done: "bg-brand" };

/** On a phone every row becomes a card. `full`: also its status and who works on it. */
export function ShipTable({ ships, me, now, full, label, declarants }: { ships: ShipmentSummary[]; me: Viewer; now: number; full?: boolean; label: string; /** Given to those who may choose the declarant. */ declarants?: Declarant[] }) {
  const tight = full ? ROOM.full : ROOM.short;
  const head = ["Ачаа", ...(full ? ["Төлөв"] : []), "Дараагийн алхам", "Хугацаа", "Бэлэн код", ...(full ? ["Мэдүүлэгч"] : []), "Шинэчилсэн"];
  return (
    <table aria-label={label} className="w-full text-left text-sm max-md:block">
      <thead className="text-xs text-ink/70 max-md:sr-only">
        <tr>
          {head.map((h) => (
            <th key={h} scope="col" className={`px-3 py-2.5 font-medium whitespace-nowrap first:pl-5 ${h === "Төлөв" || h === "Бэлэн код" || h === "Шинэчилсэн" ? tight : ""}`}>
              {h}
            </th>
          ))}
          <th scope="col" className="py-2.5 pr-5 pl-3">
            <span className="sr-only">Үйлдэл</span>
          </th>
        </tr>
      </thead>
      <tbody className="divide-y divide-ink/10 border-t border-ink/10 max-md:block max-md:border-t-0">
        {ships.map((s) => {
          const step = nextStep(s);
          const works = me.review && worksOn(me, s);
          const free = !s.assignedTo && s.status !== "released";
          const done = s.products - s.checking;
          return (
            <tr key={s.id} className="align-middle max-md:grid max-md:grid-cols-[minmax(0,1fr)_auto] max-md:gap-x-3 max-md:gap-y-1.5 max-md:px-4 max-md:py-4">
              <th scope="row" className="px-3 py-3 font-normal first:pl-5 max-md:col-span-2 max-md:p-0 max-md:first:pl-0">
                <Link href={`/shipments/${s.id}`} className="text-[15px] font-semibold break-words underline-offset-4 hover:text-brand hover:underline focus-visible:outline-2 focus-visible:outline-brand">
                  {s.name}
                </Link>
                <span className="block text-[13px] text-ink/65">{s.clientName ?? "харилцагчгүй"}</span>
              </th>
              {full && (
                <td className={`px-3 py-3 max-md:order-1 max-md:p-0 ${tight}`}>
                  <StatusTag status={s.status} />
                </td>
              )}
              <td className="px-3 py-3 max-md:col-span-2 max-md:p-0">
                <span className="flex items-start gap-2">
                  <span aria-hidden className={`mt-[7px] size-1.5 shrink-0 rounded-full ${DOT[step.turn]}`} />
                  <span className={step.turn === "act" ? "font-medium" : "text-ink/70"}>{step.label}</span>
                </span>
                {s.missing.length > 0 && <span className="line-clamp-2 pl-3.5 text-[13px] text-ink/65">Дутуу баримт: {s.missing.join(", ")}</span>}
              </td>
              <td className={`px-3 py-3 max-md:order-1 max-md:col-span-2 max-md:p-0 ${s.due ? "" : "max-md:hidden"}`}>
                <Due s={s} now={now} />
              </td>
              <td className={`px-3 py-3 whitespace-nowrap max-md:order-1 max-md:self-center max-md:p-0 ${tight}`}>
                <span className="tabular">
                  {done} / {s.products}
                </span>
                <span className="md:hidden"> код бэлэн</span>
                <span aria-hidden className="mt-1 block h-1 w-16 overflow-hidden rounded-full bg-ink/10 max-md:hidden">
                  <span className="block h-full rounded-full bg-brand" style={{ width: `${(done / Math.max(1, s.products)) * 100}%` }} />
                </span>
              </td>
              {full && <td className={`px-3 py-3 max-md:order-1 max-md:p-0 max-md:text-[13px] ${s.assignedTo ? "" : "text-ink/65"}`}>{declarants && s.status !== "released" ? <AssignSelect id={s.id} name={s.name} value={s.assignedTo ?? ""} current={s.assignedName} people={declarants} /> : (s.assignedName ?? "мэдүүлэгчгүй")}</td>}
              <td className={`tabular px-3 py-3 whitespace-nowrap text-ink/65 max-md:order-1 max-md:p-0 max-md:text-[13px] ${tight}`}>{when(s.updatedAt, now)}</td>
              <td className="py-3 pr-5 pl-3 max-md:order-2 max-md:col-span-2 max-md:p-0 max-md:pt-1.5">
                <span className="flex flex-wrap items-start justify-end gap-1.5 max-md:justify-start">
                  {me.role === "broker" && free && <TakeButton id={s.id} me={me.id} />}
                  <Link href={works ? step.href : `/shipments/${s.id}`} aria-label={`${works ? step.button : "Нээх"}: ${s.name}`} className={`${quiet} whitespace-nowrap`}>
                    {works ? step.button : "Нээх"}
                  </Link>
                </span>
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/** Filters live in the address, so a list can be linked to and the back button returns to it. */
function useFilters() {
  const params = useSearchParams();
  const set = (patch: Record<string, string>) => {
    // From the address itself: two quick changes must not undo each other.
    const next = new URLSearchParams(window.location.search);
    for (const [k, v] of Object.entries(patch)) if (v) next.set(k, v); else next.delete(k);
    window.history.replaceState(null, "", next.size ? `?${next}` : window.location.pathname);
  };
  return [params, set] as const;
}

/** The declarant's day: what they can do now, what waits for others, and what nobody has taken. */
export function WorkBoard({ ships, me, now, loose }: { ships: ShipmentSummary[]; me: Viewer; now: number; /** Products to check that belong to no shipment. */ loose: number }) {
  const [params, set] = useFilters();
  const open = ships.filter((s) => s.status !== "released").toSorted(byWork);
  const mine = open.filter((s) => s.assignedTo === me.id);
  const views = [
    { id: "act", label: "Одоо хийх", list: mine.filter((s) => nextStep(s).turn === "act"), empty: "Одоо хийх ажил алга." },
    { id: "wait", label: "Хариу хүлээж буй", list: mine.filter((s) => nextStep(s).turn === "wait"), empty: "Хүлээж буй ачаа алга." },
    { id: "free", label: "Мэдүүлэгчгүй", list: open.filter((s) => !s.assignedTo), empty: "Мэдүүлэгчгүй ачаа алга." },
  ];
  // Until one is chosen, the first with something in it.
  const view = views.find((v) => v.id === params.get("work")) ?? views.find((v) => v.list.length > 0) ?? views[0];
  return (
    <section aria-label="Ачааны ажил" className="flex min-w-0 flex-col gap-3 lg:col-span-2">
      <div role="radiogroup" aria-label="Ажлыг шүүх" className="grid grid-cols-3 gap-2 sm:gap-3">
        {views.map((v) => (
          <button key={v.id} type="button" role="radio" aria-checked={v === view} onClick={() => set({ work: v.id })} className={`flex flex-col justify-between gap-0.5 rounded-2xl border px-3 py-3 text-left focus-visible:outline-2 focus-visible:outline-brand sm:px-4 ${v === view ? "border-brand bg-paper" : "border-transparent bg-ink/[0.03] hover:bg-ink/[0.06]"}`}>
            <span className="text-xs text-ink/70">{v.label}</span>
            <span className="tabular text-2xl font-bold">{v.list.length}</span>
          </button>
        ))}
      </div>
      <div className="overflow-x-auto rounded-3xl border border-ink/10 bg-paper">
        {view.list.length === 0 ? <p className="px-5 py-8 text-sm text-ink/65">{view.empty}</p> : <ShipTable ships={view.list} me={me} now={now} label={view.label} />}
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-ink/10 px-5 py-3 text-sm">
          {loose > 0 && (
            <Link href="/queue?ship=none" className="font-semibold text-brand underline-offset-4 hover:underline">
              Ачаанд хамаараагүй {loose} бараа шалгах
            </Link>
          )}
          <Link href="/shipments" className="ml-auto font-semibold text-brand underline-offset-4 hover:underline">
            Бүх ачаа
          </Link>
        </div>
      </div>
    </section>
  );
}

const SORTS = {
  work: { label: "Хийх ажил эхэнд", by: byWork },
  due: { label: "Хугацаа ойр нь эхэнд", by: (a: ShipmentSummary, b: ShipmentSummary) => (a.due ?? "9999").localeCompare(b.due ?? "9999") },
  new: { label: "Сүүлд шинэчилсэн", by: (a: ShipmentSummary, b: ShipmentSummary) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt) },
  old: { label: "Эхэлж ирсэн", by: (a: ShipmentSummary, b: ShipmentSummary) => Date.parse(a.createdAt) - Date.parse(b.createdAt) },
  name: { label: "Нэрээр", by: (a: ShipmentSummary, b: ShipmentSummary) => a.name.localeCompare(b.name, "mn") },
};

/** Every shipment of the company, for staff. */
export function ShipBoard({ ships, me, now, declarants }: { ships: ShipmentSummary[]; me: Viewer; now: number; declarants?: Declarant[] }) {
  const [params, set] = useFilters();
  const [q, setQ] = useState(params.get("q") ?? "");
  const status = params.get("status");
  const who = params.get("who") ?? "";
  const need = params.get("need") ?? "";
  const sort = SORTS[(params.get("sort") ?? "work") as keyof typeof SORTS] ?? SORTS.work;
  const words = q.trim().toLowerCase();
  const people = [...new Map(ships.flatMap((s) => (s.assignedTo && s.assignedTo !== me.id ? [[s.assignedTo, s.assignedName ?? ""] as const] : [])))];
  const rest = ships.filter(
    (s) =>
      (!words || [s.name, s.clientName, s.assignedName].some((t) => t?.toLowerCase().includes(words))) &&
      (!who || (who === "free" ? !s.assignedTo : who === "me" ? s.assignedTo === me.id : s.assignedTo === who)) &&
      (!need || (need === "papers" ? s.missing.length > 0 : need === "late" ? dueState(s, now) === "late" : need === "soon" ? dueState(s, now) === "soon" : need === "senior" ? s.withSenior > 0 || s.seniorSaid > 0 : nextStep(s).turn === need)),
  );
  const only = isShipmentStatus(status) ? status : null;
  const shown = rest.filter((s) => !only || s.status === only).toSorted(sort.by);
  const filtered = !!(words || only || who || need);
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <input value={q} onChange={(e) => {
            setQ(e.target.value);
            set({ q: e.target.value });
          }} aria-label="Ачаа, харилцагч, мэдүүлэгч хайх" placeholder="Ачаа, харилцагч хайх" className={`${FIELD} w-full placeholder:text-ink/65 sm:w-60`} />
        <select value={who} onChange={(e) => set({ who: e.target.value })} aria-label="Мэдүүлэгчээр шүүх" className={`${FIELD} max-w-full`}>
          <option value="">Бүх мэдүүлэгч</option>
          {me.role === "broker" && <option value="me">Миний ачаа</option>}
          <option value="free">Мэдүүлэгчгүй</option>
          {people.map(([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
        <select value={need} onChange={(e) => set({ need: e.target.value })} aria-label="Хэрэгцээгээр шүүх" className={`${FIELD} max-w-full`}>
          <option value="">Бүх ажил</option>
          <option value="act">Одоо хийх</option>
          <option value="wait">Хариу хүлээж буй</option>
          <option value="late">Хугацаа хэтэрсэн</option>
          <option value="soon">Хугацаа ойртсон</option>
          <option value="papers">Баримт дутуу</option>
          <option value="senior">Ахлахтай холбоотой</option>
        </select>
        <select value={Object.keys(SORTS).find((k) => SORTS[k as keyof typeof SORTS] === sort)} onChange={(e) => set({ sort: e.target.value === "work" ? "" : e.target.value })} aria-label="Эрэмбэлэх" className={`${FIELD} max-w-full sm:ml-auto`}>
          {Object.entries(SORTS).map(([id, s]) => (
            <option key={id} value={id}>
              {s.label}
            </option>
          ))}
        </select>
      </div>
      <div role="radiogroup" aria-label="Төлөвөөр шүүх" className="flex flex-wrap gap-1">
        {[null, ...SHIPMENT_STATUSES].map((key) => (
          <button key={key ?? "all"} type="button" role="radio" aria-checked={key === only} onClick={() => set({ status: key ?? "" })} className={`${CHIP} ${key === only ? "bg-brand/10 font-semibold text-brand-strong" : "text-ink/70 hover:bg-ink/5"}`}>
            {key ? SHIPMENT_LABEL[key] : "Бүгд"} <span className="tabular">{key ? rest.filter((s) => s.status === key).length : rest.length}</span>
          </button>
        ))}
      </div>
      <p role="status" className="sr-only">
        {shown.length} ачаа
      </p>
      <div className="overflow-x-auto rounded-3xl border border-ink/10 bg-paper">
        {shown.length > 0 ? (
          <ShipTable ships={shown} me={me} now={now} full label="Ачаа" declarants={declarants} />
        ) : (
          <div className="flex flex-wrap items-center gap-3 px-5 py-8 text-sm text-ink/65">
            {filtered ? "Тохирох ачаа алга." : "Нэхэмжлэх боловсруулж, код нь хадгалагдахад ачаа энд бүртгэгдэнэ."}
            {filtered && (
              <button type="button" onClick={() => {
                setQ("");
                set({ q: "", status: "", who: "", need: "" });
              }} className={quiet}>
                Шүүлтийг арилгах
              </button>
            )}
          </div>
        )}
      </div>
    </>
  );
}
