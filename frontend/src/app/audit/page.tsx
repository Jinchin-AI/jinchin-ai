import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Empty, Loading, PageHead, quiet } from "@/components/dashboard/parts";
import { AUDIT_GROUPS, describe, isAuditGroup, type AuditRow } from "@/lib/audit";
import { canOpen } from "@/lib/roles";
import { listAudit } from "@/lib/server/audit";
import { requireUser } from "@/lib/server/auth";
import { listUsers } from "@/lib/server/users";
import { ubDay, when } from "@/lib/when";

export const metadata: Metadata = { title: "Үйлдлийн бүртгэл" };

const PAGE = 100;
const FIELD = "rounded-full border border-ink/20 bg-paper px-4 py-2 text-sm focus:border-brand focus:outline-2 focus:outline-brand/25";
const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : "");

async function Audit({ searchParams }: Pick<PageProps<"/audit">, "searchParams">) {
  const me = await requireUser("company");
  const p = await searchParams;
  const group = isAuditGroup(p.group) ? p.group : null;
  const users = await listUsers(me.companyId);
  const user = users.find((u) => u.id === one(p.user))?.id ?? null;
  const before = Number.isNaN(Date.parse(one(p.before))) ? null : one(p.before);
  // One more than shown, to know whether there are older ones.
  const found = await listAudit(me.companyId, { limit: PAGE + 1, group, user, before });
  const log = found.slice(0, PAGE);
  const name = new Map(users.map((u) => [u.id, u.name]));
  const now = new Date().getTime();
  const days = [...Map.groupBy(log, (a) => ubDay(Date.parse(a.created_at)))];
  const today = ubDay(now);
  const older = new URLSearchParams({ ...(group ? { group } : {}), ...(user ? { user } : {}), before: log.at(-1)?.created_at ?? "" });
  return (
    <div className="flex w-full max-w-[1040px] flex-col gap-5">
      <PageHead title="Үйлдлийн бүртгэл" lead="Хэн, хэзээ, юуг юу болгож өөрчилсөн." />
      <form key={`${group}-${user}`} className="flex flex-wrap items-center gap-2">
        <select name="group" defaultValue={group ?? ""} aria-label="Төрлөөр шүүх" className={FIELD}>
          <option value="">Бүх үйлдэл</option>
          {Object.entries(AUDIT_GROUPS).map(([id, g]) => (
            <option key={id} value={id}>
              {g.label}
            </option>
          ))}
        </select>
        <select name="user" defaultValue={user ?? ""} aria-label="Хүнээр шүүх" className={`${FIELD} max-w-full`}>
          <option value="">Бүх хүн</option>
          {users.map((u) => (
            <option key={u.id} value={u.id}>
              {u.name}
            </option>
          ))}
        </select>
        <button type="submit" className={quiet}>
          Шүүх
        </button>
        {(group || user || before) && (
          <Link href="/audit" className="px-2 text-sm font-semibold text-brand underline-offset-4 hover:underline">
            Шүүлтийг арилгах
          </Link>
        )}
      </form>
      {log.length === 0 && <Empty>{group || user || before ? "Тохирох үйлдэл алга." : "Бүртгэл хоосон байна."}</Empty>}
      {days.map(([day, list]) => (
        <section key={day} aria-label={day} className="flex flex-col gap-2">
          <h2 className="tabular text-sm font-semibold text-ink/70">{day === today ? "Өнөөдөр" : day.replaceAll("-", ".")}</h2>
          <ol className="divide-y divide-ink/10 rounded-3xl border border-ink/10 bg-paper px-5">
            {list.map((a) => (
              <Entry key={a.id} a={a} by={name.get(a.user_id) ?? ""} time={when(a.created_at, now).slice(-5)} link={!!a.ref && canOpen(me, a.ref)} />
            ))}
          </ol>
        </section>
      ))}
      {found.length > PAGE && (
        <Link href={`/audit?${older}`} className={`${quiet} self-center`}>
          Өмнөх үйлдлүүд
        </Link>
      )}
    </div>
  );
}

function Entry({ a, by, time, link }: { a: AuditRow; by: string; time: string; link: boolean }) {
  const { title, subject, from, to } = describe(a);
  return (
    <li className="grid gap-x-4 gap-y-0.5 py-3 text-sm sm:grid-cols-[3.25rem_minmax(0,1fr)_minmax(0,11rem)]">
      <time dateTime={a.created_at} className="tabular text-ink/65">
        {time}
      </time>
      <div className="min-w-0">
        <p className="font-semibold">{title}</p>
        <p className="break-words text-ink/80">
          {link && a.ref ? (
            <Link href={a.ref} className="font-medium text-brand underline-offset-4 hover:underline">
              {subject}
            </Link>
          ) : (
            subject
          )}
        </p>
        {to !== null && (
          <p className="break-words">
            {from !== null && (
              <>
                <span className="text-ink/65">{from}</span> <span aria-label="болгосон">→</span>{" "}
              </>
            )}
            <span className="font-medium">{to}</span>
          </p>
        )}
      </div>
      <p className="break-words text-ink/70 sm:text-right">{by}</p>
    </li>
  );
}

export default function Page({ searchParams }: PageProps<"/audit">) {
  return (
    <Suspense fallback={<Loading />}>
      <Audit searchParams={searchParams} />
    </Suspense>
  );
}
