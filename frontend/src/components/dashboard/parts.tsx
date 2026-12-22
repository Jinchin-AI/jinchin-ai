// The pieces every dashboard and list page is made of.
import Link from "next/link";
import type { ReactNode } from "react";
import { dueState, dueText, shortDay } from "@/lib/due";
import { SHIPMENT_LABEL, type ShipmentStatus, type ShipmentSummary } from "@/lib/shipment";
import { when } from "@/lib/when";
import { AlertIcon } from "../icons";

export const primary =
  "rounded-full bg-brand px-5 py-2.5 text-sm font-semibold text-on-brand outline-offset-2 hover:bg-brand-strong focus-visible:outline-2 focus-visible:outline-brand disabled:opacity-60";
export const quiet =
  "rounded-full border border-ink/20 bg-paper px-4 py-2 text-sm font-semibold outline-offset-2 hover:bg-ink/5 focus-visible:outline-2 focus-visible:outline-brand disabled:opacity-50";

export function PageHead({ title, lead, of, children }: { title: string; lead?: string; /** The open workspace: the page shows only its work. */ of?: string | null; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
      <div className="min-w-0">
        <h1 className="text-[30px] leading-tight font-bold tracking-[-0.02em] break-words">{title}</h1>
        {of && <p className="mt-1 text-[15px] font-semibold text-brand">Ажлын орчин: {of}</p>}
        {lead && <p className="mt-1 text-[15px] text-ink/65">{lead}</p>}
      </div>
      {children && <div className="flex flex-wrap gap-2">{children}</div>}
    </div>
  );
}

export const Loading = () => (
  <div role="status" className="flex w-full max-w-[1040px] flex-col gap-4">
    <span className="sr-only">Ачаалж байна…</span>
    <div className="h-14 w-64 animate-pulse rounded-2xl bg-ink/[0.04]" />
    <div className="h-56 animate-pulse rounded-3xl bg-ink/[0.04]" />
  </div>
);

export function Card({ id, title, note, link, wide, children }: { /** To link to it. */ id?: string; title: string; note?: string; link?: { href: string; label: string }; /** Both columns. */ wide?: boolean; children: ReactNode }) {
  return (
    <section id={id} className={`flex min-w-0 scroll-mt-20 flex-col gap-3 rounded-3xl border border-ink/10 bg-paper p-5 ${wide ? "lg:col-span-2" : ""}`}>
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-lg font-bold">{title}</h2>
        {link && (
          <Link href={link.href} className="shrink-0 text-sm font-semibold text-brand underline-offset-4 hover:underline">
            {link.label}
          </Link>
        )}
      </div>
      {note && <p className="-mt-2 text-[13px] text-ink/65">{note}</p>}
      {children}
    </section>
  );
}

export const Empty = ({ children }: { children: ReactNode }) => <p className="py-3 text-sm text-ink/65">{children}</p>;

export type Tile = { label: string; value: number | string; /** What it is measured against. */ note?: string; href?: string; /** Someone should act on it. */ warn?: boolean };

export function Tiles({ list }: { list: Tile[] }) {
  return (
    <dl className="grid grid-cols-2 gap-3 md:grid-cols-3">
      {list.map((t) => (
        <div key={t.label} className={`relative flex flex-col gap-0.5 rounded-2xl bg-ink/[0.03] px-4 py-3 ${t.href ? "hover:bg-ink/[0.06]" : ""}`}>
          <dt className="text-xs text-ink/70">
            {t.href ? (
              <Link href={t.href} className="after:absolute after:inset-0 after:rounded-2xl focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-brand">
                {t.label}
              </Link>
            ) : (
              t.label
            )}
          </dt>
          <dd className="flex items-center gap-1.5 text-2xl font-bold">
            {t.value}
            {t.warn && <AlertIcon className="size-4 text-warn" />}
          </dd>
          {t.note && <dd className={`text-xs ${t.warn ? "text-warn" : "text-ink/65"}`}>{t.note}</dd>}
        </div>
      ))}
    </dl>
  );
}

export const List = ({ children }: { children: ReactNode }) => <ul className="-my-1 divide-y divide-ink/10">{children}</ul>;

/** One line of a list: what it is, a detail under it, and something at the end. */
export function Item({ href, title, detail, end }: { href?: string; title: string; detail?: ReactNode; end?: ReactNode }) {
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2.5 py-2.5">
      <div className="min-w-0 flex-1 basis-48">
        {href ? (
          <Link href={href} className="block text-[15px] font-semibold break-words underline-offset-4 hover:text-brand hover:underline focus-visible:outline-2 focus-visible:outline-brand">
            {title}
          </Link>
        ) : (
          <p className="text-[15px] font-semibold break-words">{title}</p>
        )}
        {detail && <div className="text-[13px] text-ink/65">{detail}</div>}
      </div>
      {end && <div className="shrink-0 text-right text-sm">{end}</div>}
    </li>
  );
}

const DUE = { late: "text-warn font-semibold", soon: "text-warn", ok: "text-ink/65" };
/** A deadline, and in words how far it is. */
export function Due({ s, now }: { s: { due: string | null; status: string }; now: number }) {
  if (!s.due) return null;
  const state = dueState(s, now);
  return (
    <span className={`whitespace-nowrap ${state ? DUE[state] : "text-ink/65"}`}>
      <span className="tabular">{shortDay(s.due)}</span>
      {state && <span className="block text-[13px]">{dueText(s.due, now)}</span>}
    </span>
  );
}

const TONE: Record<ShipmentStatus, string> = {
  new: "bg-ink/[0.06] text-ink/75",
  checking: "bg-ink/[0.06] text-ink/75",
  waiting: "bg-warn/10 text-warn",
  declared: "bg-brand/10 text-brand-strong",
  released: "bg-brand/10 text-brand-strong",
};
/** `client`: as the one who sent it reads it. */
export const StatusTag = ({ status, client }: { status: ShipmentStatus; client?: boolean }) => (
  <span className={`rounded-full px-2.5 py-1 text-xs font-semibold whitespace-nowrap ${TONE[status]}`}>{client && status === "new" ? "Илгээсэн" : SHIPMENT_LABEL[status]}</span>
);

/** A shipment in a list. `people`: say whose it is and who works on it. */
export function ShipmentItem({ s, now, people, end }: { s: ShipmentSummary; now?: number; people?: boolean; end?: ReactNode }) {
  const facts = [`${s.products} бараа`, when(s.updatedAt, now)];
  if (people) facts.push(s.clientName ?? "харилцагчгүй", s.assignedName ?? "мэдүүлэгчгүй");
  const needs = [
    s.checking > 0 && `${s.checking} код шалгаж байна`,
    s.missing.length > 0 && `${s.missing.length} бичиг баримт дутуу`,
    s.needs.length > s.missing.length && `${s.needs.length - s.missing.length} асуулт хариугүй`,
    people && s.answers > 0 && `харилцагчаас ${s.answers} шинэ хариу ирсэн`,
    people && s.unanswered && "харилцагч хариу хүлээж байна",
  ].filter(Boolean);
  return (
    <Item
      href={`/shipments/${s.id}`}
      title={s.name}
      detail={
        <>
          {facts.join(" · ")}
          {needs.length > 0 && <span className="block text-warn">{needs.join(", ")}</span>}
        </>
      }
      end={end ?? <StatusTag status={s.status} />}
    />
  );
}

/** One bar a day. The hidden table says the same to a screen reader. */
export function DayBars({ days, unit }: { days: { day: string; n: number }[]; unit: string }) {
  const max = Math.max(1, ...days.map((d) => d.n));
  const md = (day: string) => day.slice(5).replace("-", "/");
  return (
    <figure>
      <div aria-hidden className="relative flex h-28 items-end gap-[2px] border-b border-ink/15 pt-6">
        <span className="absolute top-0 left-0 text-xs text-ink/65">Хамгийн их нь {max}</span>
        {days.map((d) => (
          <div key={d.day} className="group relative flex h-full flex-1 items-end justify-center">
            <div className="w-full max-w-6 rounded-t-[4px] bg-brand group-hover:bg-brand-strong" style={{ height: d.n ? `max(3px, ${(d.n / max) * 100}%)` : 0 }} />
            <span className="pointer-events-none absolute bottom-full z-10 hidden rounded-lg bg-ink px-2 py-1 text-xs whitespace-nowrap text-page group-hover:block group-first:left-0 group-last:right-0">
              {md(d.day)}: {d.n} {unit}
            </span>
          </div>
        ))}
      </div>
      <div aria-hidden className="mt-1 flex justify-between text-xs text-ink/65">
        <span>{md(days[0].day)}</span>
        <span>{md(days[days.length - 1].day)}</span>
      </div>
      {/* The wrapper, not the table: a table keeps its full height whatever it is told. */}
      <div className="sr-only">
        <table>
          <caption>Өдөр бүрийн {unit}</caption>
          <tbody>
            {days.map((d) => (
              <tr key={d.day}>
                <th scope="row">{d.day}</th>
                <td>{d.n}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </figure>
  );
}
