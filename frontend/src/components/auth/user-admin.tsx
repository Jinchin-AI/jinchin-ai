"use client";

import { useActionState, useState, useTransition } from "react";
import { addClientAction, addUserAction, resetPasswordAction, setActiveAction, setRoleAction, type UserState } from "@/app/users/actions";
import { ROLE_INFO, ROLES, type Role } from "@/lib/roles";

type Row = { id: string; name: string; email: string; role: Role; active: boolean; lastLoginAt: string | null; clientName: string | null };
type ClientRow = { id: string; name: string; people: number };

const INPUT =
  "w-full rounded-xl border border-ink/20 bg-paper px-3.5 py-2.5 text-[15px] placeholder:text-ink/40 focus:border-brand focus:outline-2 focus:outline-brand/25";
const SMALL =
  "rounded-full border border-ink/15 px-3 py-1.5 text-[13px] text-ink/75 hover:border-brand hover:text-brand focus-visible:outline-2 focus-visible:outline-brand disabled:opacity-50";

// Fixed time zone and numeric parts, so the server and the browser print the same text.
const UB = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Ulaanbaatar",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
function when(iso: string | null): string {
  if (!iso) return "Нэвтрээгүй";
  const p = Object.fromEntries(UB.formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
  return `${p.month}.${p.day} ${p.hour}:${p.minute}`;
}

/** The one-time password, with a copy button. It is not shown again after this page reloads. */
function NewPassword({ email, password }: { email?: string; password: string }) {
  const [copied, setCopied] = useState(false);
  const text = email ? `И-мэйл: ${email}\nНууц үг: ${password}` : password;
  return (
    <div className="flex flex-col gap-2 rounded-2xl border border-brand/30 bg-brand/[0.06] p-4">
      <p className="text-sm font-semibold">Нэвтрэх мэдээллийг тухайн хүнд өгнө үү</p>
      <pre className="whitespace-pre-wrap rounded-xl bg-paper px-3 py-2 font-mono text-[14px]">{text}</pre>
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          className={SMALL}
          onClick={() => navigator.clipboard?.writeText(text).then(() => setCopied(true))}
        >
          {copied ? "Хуулсан" : "Хуулах"}
        </button>
        <span className="text-xs text-ink/60">Энэ нууц үгийг дахин харуулахгүй.</span>
      </div>
    </div>
  );
}

function UserRow({ u, self }: { u: Row; self: boolean }) {
  const [pending, start] = useTransition();
  const [out, setOut] = useState<UserState>();
  const act = (f: () => Promise<UserState>) => start(async () => setOut(await f()));

  return (
    <li className={`flex flex-col gap-3 px-4 py-4 sm:px-5 ${u.active ? "" : "opacity-60"}`}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="min-w-[200px] flex-1">
          <p className="truncate font-semibold">
            {u.name} {self && <span className="text-xs font-normal text-ink/55">(та)</span>}
          </p>
          <p className="truncate text-sm text-ink/60">
            {u.email}
            {u.role === "client" && u.clientName && <span className="text-ink/80"> · {u.clientName}</span>}
          </p>
        </div>
        <label className="sr-only" htmlFor={`role-${u.id}`}>
          {u.name}-ийн эрх
        </label>
        <select
          id={`role-${u.id}`}
          value={u.role}
          disabled={pending || !u.active}
          onChange={(e) => act(() => setRoleAction(u.id, e.target.value))}
          className="rounded-full border border-ink/20 bg-paper px-3 py-1.5 text-sm focus:border-brand focus:outline-2 focus:outline-brand/25"
        >
          {ROLES.map((r) => (
            <option key={r} value={r}>
              {ROLE_INFO[r].label}
            </option>
          ))}
        </select>
        <span className="w-24 text-right text-xs text-ink/55">{u.active ? when(u.lastLoginAt) : "Хаалттай"}</span>
        <div className="flex gap-2">
          <button type="button" className={SMALL} disabled={pending} onClick={() => act(() => resetPasswordAction(u.id))}>
            Нууц үг шинэчлэх
          </button>
          {!self && (
            <button type="button" className={SMALL} disabled={pending} onClick={() => act(() => setActiveAction(u.id, !u.active))}>
              {u.active ? "Хаах" : "Нээх"}
            </button>
          )}
        </div>
      </div>
      {out?.error && <p className="text-sm text-warn">{out.error}</p>}
      {out?.password ? <NewPassword email={u.email} password={out.password} /> : out?.done && <p className="text-sm text-brand">{out.done}</p>}
    </li>
  );
}

/** Client companies: each is a workspace its people share and the brokerage's declarants can open. */
function Clients({ clients }: { clients: ClientRow[] }) {
  const [state, action, pending] = useActionState(addClientAction, undefined);
  return (
    <section aria-labelledby="clients" className="rounded-3xl border border-ink/10 bg-paper p-5 sm:p-6">
      <h2 id="clients" className="text-lg font-bold">
        Харилцагч компаниуд
      </h2>
      <p className="mb-4 text-sm text-ink/65">Компани бүр өөрийн ажлын орчинтой. Мэдүүлэгч, ахлах бүгдийг нь нээж ажиллана.</p>
      {clients.length > 0 && (
        <div className="mb-4 flex flex-wrap gap-2">
          {clients.map((c) => (
            <span key={c.id} className="rounded-full bg-ink/[0.05] px-3 py-1.5 text-sm">
              {c.name} <span className="tabular text-ink/55">· {c.people} хүн</span>
            </span>
          ))}
        </div>
      )}
      <form action={action} className="flex flex-wrap gap-2">
        <input name="name" required placeholder="Компанийн нэр" aria-label="Харилцагч компанийн нэр" className={`${INPUT} max-w-xs flex-1`} />
        <button type="submit" disabled={pending} className="rounded-full border border-ink/20 px-5 py-2.5 text-sm font-semibold hover:bg-ink/5 disabled:opacity-60">
          {pending ? "Нэмж байна…" : "Компани нэмэх"}
        </button>
      </form>
      {state?.error && (
        <p role="alert" className="mt-3 text-sm text-warn">
          {state.error}
        </p>
      )}
      {state?.done && !state.error && <p className="mt-3 text-sm text-brand">{state.done}</p>}
    </section>
  );
}

export function UserAdmin({ company, selfId, users, clients }: { company: string; selfId: string; users: Row[]; clients: ClientRow[] }) {
  const [state, action, pending] = useActionState(addUserAction, undefined);
  const [role, setRole] = useState<string>("broker");
  const [pick, setPick] = useState<string>("");
  const active = users.filter((u) => u.active).length;

  return (
    <div className="flex w-full max-w-[960px] flex-col gap-6">
      <div>
        <p className="text-sm font-medium text-brand">{company}</p>
        <h1 className="text-[30px] font-bold">Хэрэглэгчид</h1>
        <p className="text-[15px] text-ink/65">
          {active} хүн нэвтрэх эрхтэй. Хүн бүр зөвхөн эрхэд нь тохирох хэсгийг харна.
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_300px]">
        <div className="flex flex-col gap-6">
          <section aria-labelledby="add" className="rounded-3xl border border-ink/10 bg-paper p-5 sm:p-6">
            <h2 id="add" className="mb-4 text-lg font-bold">
              Хүн нэмэх
            </h2>
            <form
              action={action}
              className="grid gap-3 sm:grid-cols-[1fr_1fr_190px_auto] sm:items-end"
            >
              <label className="flex flex-col gap-1.5 text-sm font-medium">
                Нэр
                <input name="name" required className={INPUT} />
              </label>
              <label className="flex flex-col gap-1.5 text-sm font-medium">
                И-мэйл
                <input name="email" type="email" required className={INPUT} />
              </label>
              <label className="flex flex-col gap-1.5 text-sm font-medium">
                Эрх
                <select name="role" value={role} onChange={(e) => setRole(e.target.value)} className={INPUT}>
                  {ROLES.map((r) => (
                    <option key={r} value={r}>
                      {ROLE_INFO[r].label}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="submit"
                disabled={pending}
                className="rounded-full bg-brand px-5 py-2.5 text-sm font-semibold text-on-brand hover:bg-brand-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:opacity-60"
              >
                {pending ? "Нэмж байна…" : "Нэмэх"}
              </button>
              {role === "client" && (
                <div className="grid gap-3 sm:col-span-4 sm:grid-cols-2">
                  <label className="flex flex-col gap-1.5 text-sm font-medium">
                    Харилцагч компани
                    <select name="client" required value={pick} onChange={(e) => setPick(e.target.value)} className={INPUT}>
                      <option value="" disabled>
                        Сонгоно уу
                      </option>
                      {clients.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                      <option value="new">＋ Шинэ компани…</option>
                    </select>
                  </label>
                  {pick === "new" && (
                    <label className="flex flex-col gap-1.5 text-sm font-medium">
                      Шинэ компанийн нэр
                      <input name="newClient" required className={INPUT} />
                    </label>
                  )}
                </div>
              )}
            </form>
            {state?.error && (
              <p role="alert" className="mt-3 text-sm text-warn">
                {state.error}
              </p>
            )}
            {state?.password && (
              <div className="mt-4 flex flex-col gap-2">
                <p className="text-sm text-brand">{state.done}</p>
                <NewPassword email={state.email} password={state.password} />
              </div>
            )}
          </section>

          <Clients clients={clients} />
        </div>

        <aside aria-labelledby="roles" className="flex flex-col gap-3 self-start rounded-3xl bg-ink/[0.03] p-5">
          <h2 id="roles" className="font-bold">
            Эрхүүд
          </h2>
          <dl className="flex flex-col gap-3">
            {ROLES.map((r) => (
              <div key={r}>
                <dt className="text-sm font-semibold">{ROLE_INFO[r].label}</dt>
                <dd className="text-sm text-ink/65">{ROLE_INFO[r].about}</dd>
              </div>
            ))}
          </dl>
        </aside>
      </div>

      <section aria-label="Хэрэглэгчдийн жагсаалт" className="overflow-hidden rounded-3xl border border-ink/10 bg-paper">
        <ul className="divide-y divide-ink/10">
          {users.map((u) => (
            <UserRow key={u.id} u={u} self={u.id === selfId} />
          ))}
        </ul>
      </section>
    </div>
  );
}
