"use client";
// The company's people in one table, and the two dialogs that change it: inviting someone, and managing one person.

import { useRouter } from "next/navigation";
import { useActionState, useEffect, useState, useTransition } from "react";
import { accessAction, addClientAction, closeAction, inviteAction, linkAction, moveClientAction, openAction, type UserState } from "@/app/users/actions";
import { can, isWorkRole, rightsDiff, ROLE_INFO, roleLabel, WORK_ROLES, type Role } from "@/lib/roles";
import type { Access, Member } from "@/lib/server/staff";
import { when } from "@/lib/when";
import { Modal } from "../dashboard/modal";
import { primary, quiet } from "../dashboard/parts";
import { INPUT } from "../dashboard/shipment-forms";

const FIELD = "rounded-full border border-ink/20 bg-paper px-4 py-2 text-sm focus:border-brand focus:outline-2 focus:outline-brand/25";
const LABEL = "flex min-w-0 flex-col gap-1.5 text-sm font-medium";
const LINK_DAYS = 7;

/** The link to hand over, with a copy button. It is not shown again after this page reloads. */
export function InviteLink({ token }: { token: string }) {
  const [copied, setCopied] = useState(false);
  const link = `${typeof window === "undefined" ? "" : window.location.origin}/invite?t=${token}`;
  return (
    <div className="flex flex-col gap-2 rounded-2xl border border-brand/30 bg-brand/[0.06] p-4">
      <p className="text-sm font-semibold">Энэ холбоосыг тухайн хүнд илгээнэ үү</p>
      <p className="rounded-xl bg-paper px-3 py-2 text-[13px] break-all">{link}</p>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className={quiet} onClick={() => navigator.clipboard?.writeText(link).then(() => setCopied(true))}>
          {copied ? "Хуулсан" : "Хуулах"}
        </button>
        <span className="text-xs text-ink/65">Тэр хүн нууц үгээ өөрөө зохионо. 7 хоног хүчинтэй, нэг удаа ашиглана.</span>
      </div>
    </div>
  );
}

const Said = ({ out }: { out: UserState }) => (
  <>
    {out?.error && (
      <p role="alert" className="text-sm text-warn">
        {out.error}
      </p>
    )}
    <p role="status" className="text-sm text-brand-strong empty:hidden">
      {out?.done}
    </p>
    {out?.invite && <InviteLink token={out.invite} />}
  </>
);

const STATE = {
  active: { label: "Идэвхтэй", tone: "bg-brand/10 text-brand-strong" },
  invited: { label: "Урилга хүлээж буй", tone: "bg-warn/10 text-warn" },
  off: { label: "Хаалттай", tone: "bg-ink/[0.06] text-ink/75" },
};
const stateOf = (u: Member): keyof typeof STATE => (!u.active ? "off" : u.joined ? "active" : "invited");

/** The professional work, one of the list. "admin" stands for none. */
function RolePicker({ value, onChange, choices, disabled }: { value: Role; onChange: (r: Role) => void; choices: readonly Role[]; disabled?: boolean }) {
  return (
    <fieldset className="flex flex-col gap-1.5" disabled={disabled}>
      <legend className="mb-1.5 text-sm font-medium">Мэргэжлийн эрх</legend>
      {choices.map((r) => (
        <label key={r} className="flex cursor-pointer items-start gap-3 rounded-2xl border border-ink/10 px-4 py-2.5 has-checked:border-brand has-checked:bg-brand/[0.05]">
          <input type="radio" name="role" value={r} checked={value === r} onChange={() => onChange(r)} className="mt-1 size-4 shrink-0 accent-[var(--brand)]" />
          <span className="min-w-0">
            <span className="block text-sm font-semibold">{r === "admin" ? "Мэргэжлийн эрхгүй" : ROLE_INFO[r].label}</span>
            <span className="block text-[13px] text-ink/65">{r === "admin" ? "Зөвхөн админ. Код, ачааг харна, шийдэхгүй." : ROLE_INFO[r].about}</span>
          </span>
        </label>
      ))}
    </fieldset>
  );
}

function AdminBox({ checked, onChange, disabled, note }: { checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; note?: string }) {
  return (
    <label className="flex items-start gap-3 rounded-2xl bg-ink/[0.03] px-4 py-3">
      <input type="checkbox" name="admin" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} className="mt-1 size-4 shrink-0 accent-[var(--brand)]" />
      <span className="min-w-0">
        <span className="block text-sm font-semibold">Админ эрх</span>
        <span className="block text-[13px] text-ink/65">{note ?? "Хэрэглэгч, эрх, компанийн тохиргоо, үйлдлийн бүртгэл. Код батлах эрх өгөхгүй."}</span>
      </span>
    </label>
  );
}

export type Firm = { id: string; name: string; people: number };

/** Which client company a client user belongs to, or a new one. Its people share one workspace. */
function FirmPicker({ firms, typed, disabled }: { firms: Firm[]; typed?: { client: string; newClient: string }; disabled: boolean }) {
  // React resets the form after each try: a select goes back to the option it was made with, so it is made again with the last pick.
  const first = typed?.client || (firms.length === 0 ? "new" : "");
  const [pick, setPick] = useState(first);
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <label className={LABEL}>
        Харилцагч компани
        <select key={first} name="client" required defaultValue={first} disabled={disabled} onChange={(e) => setPick(e.target.value)} className={INPUT}>
          <option value="">Сонгоно уу</option>
          {firms.map((f) => (
            <option key={f.id} value={f.id}>
              {f.name}
            </option>
          ))}
          <option value="new">＋ Шинэ компани…</option>
        </select>
      </label>
      {pick === "new" && (
        <label className={LABEL}>
          Шинэ компанийн нэр
          <input name="newClient" required maxLength={200} defaultValue={typed?.newClient} className={INPUT} />
        </label>
      )}
      <p className="text-[13px] text-ink/65 sm:col-span-2">Нэг компанийн хүмүүс ачаа, түүхээ хамт харна. Бусад компанийнхыг харахгүй.</p>
    </div>
  );
}

/** The client companies the brokerage serves: one workspace each. */
function Firms({ firms }: { firms: Firm[] }) {
  const [out, action, pending] = useActionState(addClientAction, undefined);
  return (
    <section aria-labelledby="firms" className="flex flex-col gap-4 rounded-3xl border border-ink/10 bg-paper p-5">
      <div>
        <h2 id="firms" className="text-lg font-bold">
          Харилцагч компаниуд
        </h2>
        <p className="text-sm text-ink/65">Компани бүр тусдаа ажлын орчинтой. Дээд мөрний сонголтоор нээнэ.</p>
      </div>
      {firms.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {firms.map((f) => (
            <li key={f.id} className="rounded-full border border-ink/10 px-3.5 py-1.5 text-sm break-words">
              <span className="font-semibold">{f.name}</span> <span className="tabular text-ink/65">· {f.people} хүн</span>
            </li>
          ))}
        </ul>
      )}
      <form action={action} className="flex flex-wrap items-center gap-2">
        <input name="name" required maxLength={200} aria-label="Шинэ харилцагч компанийн нэр" placeholder="Компанийн нэр" className={`${FIELD} w-full placeholder:text-ink/65 sm:w-72`} />
        <button type="submit" disabled={pending} className={quiet}>
          Компани нэмэх
        </button>
      </form>
      <Said out={out} />
    </section>
  );
}

/** Moves a client user to another client company. */
function MoveFirm({ u, firms, pending, onMove }: { u: Member; firms: Firm[]; pending: boolean; onMove: (id: string) => void }) {
  const [to, setTo] = useState(u.clientId ?? "");
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onMove(to);
      }}
      className="flex flex-col gap-3"
    >
      <label className={LABEL}>
        Харилцагч компани
        <select required value={to} disabled={pending} onChange={(e) => setTo(e.target.value)} className={INPUT}>
          <option value="">Сонгоогүй</option>
          {firms.map((f) => (
            <option key={f.id} value={f.id}>
              {f.name}
            </option>
          ))}
        </select>
      </label>
      {to !== "" && to !== u.clientId && (
        <>
          <p className="text-[13px] text-ink/70">Шинэ компанийн ачаа, түүхийг харна, өмнөх компанийнхыг харахаа болино. Дахин нэвтэрнэ.</p>
          <button type="submit" disabled={pending} className={`${primary} self-start`}>
            Компанийг солих
          </button>
        </>
      )}
    </form>
  );
}

function InviteDialog({ firms, client, onClose }: { firms: Firm[]; /** Opened from the list of clients. */ client: boolean; onClose: () => void }) {
  const [state, action, pending] = useActionState(inviteAction, undefined);
  const [role, setRole] = useState<Role>(client ? "client" : "broker");
  const [admin, setAdmin] = useState(false);
  const pure = role === "admin";
  return (
    <Modal title="Хүн урих" lead={state?.invite ? undefined : "Нэвтрэх холбоос үүснэ. Систем имэйл илгээхгүй тул холбоосыг та өөрөө дамжуулна."} busy={pending} onClose={onClose}>
      {state?.invite ? (
        <div className="flex flex-col items-start gap-4">
          <div className="flex w-full flex-col gap-3">
            <Said out={state} />
          </div>
          <button type="button" onClick={(e) => e.currentTarget.closest("dialog")?.close()} className={primary}>
            Болсон
          </button>
        </div>
      ) : (
        <form action={action} className="flex flex-col gap-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className={LABEL}>
              Нэр
              <input name="name" data-focus required maxLength={200} defaultValue={state?.typed?.name} className={INPUT} />
            </label>
            <label className={LABEL}>
              Имэйл (нэвтрэх хаяг)
              <input name="email" type="email" required maxLength={200} defaultValue={state?.typed?.email} className={INPUT} />
            </label>
          </div>
          <RolePicker value={role} onChange={setRole} choices={["broker", "senior", "sales", "client", "admin"]} disabled={pending} />
          {role === "client" && <FirmPicker firms={firms} typed={state?.typed} disabled={pending} />}
          {role !== "client" && <AdminBox checked={pure || admin} onChange={setAdmin} disabled={pure || pending} />}
          <Said out={state} />
          <button type="submit" disabled={pending} className={`${primary} self-start`}>
            {pending ? "Үүсгэж байна…" : "Урилга үүсгэх"}
          </button>
        </form>
      )}
    </Modal>
  );
}

/** Who takes over the open shipments of someone who can no longer work on them. */
function Successor({ u, people, value, onChange, disabled }: { u: Member; people: Member[]; value: string | undefined; onChange: (v: string | undefined) => void; disabled?: boolean }) {
  return (
    <label className={LABEL}>
      {u.open} нээлттэй ачааг хэнд шилжүүлэх вэ?
      <select required value={value === undefined ? "?" : value} disabled={disabled} onChange={(e) => onChange(e.target.value === "?" ? undefined : e.target.value)} className={INPUT}>
        <option value="?">Сонгоно уу</option>
        {people
          .filter((p) => p.id !== u.id && p.active && can(p, "approve"))
          .map((p) => (
            <option key={p.id} value={p.id}>
              {p.name} · {p.open} ачаа
            </option>
          ))}
        <option value="">Мэдүүлэгчгүй үлдээх</option>
      </select>
    </label>
  );
}

const Changes = ({ title, list }: { title: string; list: string[] }) =>
  list.length === 0 ? null : (
    <div>
      <p className="text-xs font-semibold text-ink/70">{title}</p>
      <ul className="list-disc pl-4 text-sm">
        {list.map((l) => (
          <li key={l}>{l}</li>
        ))}
      </ul>
    </div>
  );

function MemberDialog({ u, self, people, firms, onClose }: { u: Member; self: boolean; people: Member[]; firms: Firm[]; onClose: () => void }) {
  const [pending, start] = useTransition();
  const [out, setOut] = useState<UserState>();
  const [access, setAccess] = useState<Access>({ role: u.role, admin: u.admin });
  const [to, setTo] = useState<string | undefined>();
  const [asking, setAsking] = useState<"close" | "link" | null>(null);
  const act = (f: () => Promise<UserState>) =>
    start(async () => {
      setOut(undefined);
      const r = await f();
      setOut(r);
      if (!r?.error) {
        setAsking(null);
        setTo(undefined);
      }
    });
  const client = u.role === "client";
  const changed = access.role !== u.role || access.admin !== u.admin;
  const diff = rightsDiff(u, access);
  const loses = changed && u.open > 0 && !can(access, "approve");
  const section = "flex flex-col gap-3 border-t border-ink/10 pt-4";
  return (
    <Modal title={u.name} lead={`${u.email} · ${roleLabel(u)} · ${STATE[stateOf(u)].label.toLowerCase()}`} busy={pending} onClose={onClose}>
      <div className="flex flex-col gap-5">
        <div className="flex flex-col gap-3 empty:hidden">
          <Said out={out} />
        </div>
        {client && u.active && <MoveFirm key={u.clientId} u={u} firms={firms} pending={pending} onMove={(id) => act(() => moveClientAction(u.id, id, u.version))} />}
        {!client && u.active && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              act(() => accessAction(u.id, access, u.version, loses ? to : undefined));
            }}
            className="flex flex-col gap-3"
          >
            <RolePicker
              value={access.role}
              // Without professional work only the administrator's right is left.
              onChange={(role) => setAccess((a) => ({ role, admin: a.admin || role === "admin" }))}
              choices={[...WORK_ROLES, "admin"]}
              disabled={pending}
            />
            <AdminBox
              checked={access.admin}
              disabled={pending || self || access.role === "admin"}
              onChange={(admin) => setAccess((a) => ({ ...a, admin }))}
              note={self ? "Өөрийн админ эрхийг өөр админ хасна." : access.role === "admin" ? "Мэргэжлийн эрхгүй хүн заавал админ байна." : undefined}
            />
            {changed && (
              <div className="flex flex-col gap-3 rounded-2xl border border-warn/40 bg-warn/[0.05] p-4">
                <div className="grid gap-3 sm:grid-cols-2">
                  <Changes title="Нэмэгдэх" list={diff.gained} />
                  <Changes title="Хасагдах" list={diff.lost} />
                </div>
                {loses && <Successor u={u} people={people} value={to} onChange={setTo} disabled={pending} />}
                <p className="text-[13px] text-ink/70">{self ? "Хадгалсны дараа та дахин нэвтэрнэ." : "Хадгалмагц энэ хүн бүх төхөөрөмжөөс гарч, дахин нэвтэрнэ."}</p>
              </div>
            )}
            <button type="submit" disabled={pending || !changed || (loses && to === undefined)} className={`${primary} self-start`}>
              Эрх хадгалах
            </button>
          </form>
        )}
        {self ? (
          <p className={`${section} text-sm text-ink/70`}>Өөрийн нууц үгийг «Тохиргоо» хэсгээс солино. Өөрийн нэвтрэх эрхийг хаах боломжгүй.</p>
        ) : !u.active ? (
          <div className="flex flex-col items-start gap-3">
            <p className="text-sm text-ink/70">Нэвтрэх эрх хаалттай. Нээвэл өмнөх эрх, нууц үгээрээ нэвтэрнэ. Шилжүүлсэн ачаа буцаж ирэхгүй.</p>
            <button type="button" disabled={pending} onClick={() => act(() => openAction(u.id, u.version))} className={primary}>
              Нэвтрэх эрх нээх
            </button>
          </div>
        ) : (
          <div className={section}>
            {asking === null && (
              <div className="flex flex-wrap gap-2">
                <button type="button" disabled={pending} onClick={() => (u.joined ? setAsking("link") : act(() => linkAction(u.id)))} className={quiet}>
                  {u.joined ? "Нууц үг сэргээх холбоос" : "Шинэ урилгын холбоос"}
                </button>
                <button type="button" disabled={pending} onClick={() => setAsking("close")} className={`${quiet} text-warn`}>
                  Нэвтрэх эрх хаах
                </button>
              </div>
            )}
            {asking === "link" && (
              <>
                <p className="text-sm">Одоогийн нууц үг нь тэр дороо хүчингүй болж, холбоосоор шинээр зохионо. Үргэлжлүүлэх үү?</p>
                <div className="flex flex-wrap gap-2">
                  <button type="button" disabled={pending} onClick={() => act(() => linkAction(u.id))} className={primary}>
                    Холбоос үүсгэх
                  </button>
                  <button type="button" disabled={pending} onClick={() => setAsking(null)} className={quiet}>
                    Болих
                  </button>
                </div>
              </>
            )}
            {asking === "close" && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  act(() => closeAction(u.id, u.version, u.open > 0 ? to : undefined));
                }}
                className="flex flex-col gap-3"
              >
                <p className="text-sm">
                  {u.name} бүх төхөөрөмжөөс гарч, дахин нэвтэрч чадахгүй. {client ? "Ачаа, түүх нь хэвээр үлдэнэ." : "Хийсэн ажил, түүх нь хэвээр үлдэнэ."}
                </p>
                {u.open > 0 && <Successor u={u} people={people} value={to} onChange={setTo} disabled={pending} />}
                <div className="flex flex-wrap gap-2">
                  <button type="submit" disabled={pending || (u.open > 0 && to === undefined)} className={primary}>
                    Эрхийг хаах
                  </button>
                  <button type="button" disabled={pending} onClick={() => setAsking(null)} className={quiet}>
                    Болих
                  </button>
                </div>
              </form>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}

export function UserBoard({ list, firms, selfId, now, inviting, state }: { list: Member[]; firms: Firm[]; selfId: string; now: number; /** Opened by a link that asks to invite someone. */ inviting: boolean; state: string }) {
  const router = useRouter();
  const [adding, setAdding] = useState(inviting);
  // A page left open behind another one keeps its state, so a second visit by the same link has to ask again.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { if (inviting) setAdding(true); }, [inviting]);
  const closeInvite = () => {
    setAdding(false);
    // Otherwise a reload opens the dialog again.
    if (inviting) router.replace("/users", { scroll: false });
  };
  const [openId, setOpenId] = useState<string | null>(null);
  const [kind, setKind] = useState<"staff" | "client">(state && !list.some((u) => u.role !== "client" && stateOf(u) === state) && list.some((u) => u.role === "client" && stateOf(u) === state) ? "client" : "staff");
  const [q, setQ] = useState("");
  const [role, setRole] = useState("");
  const [only, setOnly] = useState(Object.hasOwn(STATE, state) ? state : "");
  const groups = { staff: list.filter((u) => u.role !== "client"), client: list.filter((u) => u.role === "client") };
  const words = q.trim().toLowerCase();
  const shown = groups[kind].filter(
    (u) => (!words || u.name.toLowerCase().includes(words) || u.clientName?.toLowerCase().includes(words) || u.email.includes(words)) && (!only || stateOf(u) === only) && (kind === "client" || !role || (role === "admin" ? u.admin : u.role === role)),
  );
  const current = list.find((u) => u.id === openId);
  const head = kind === "staff" ? ["Нэр", "Мэргэжлийн эрх", "Төлөв", "Нээлттэй ачаа", "Сүүлд нэвтэрсэн"] : ["Нэр", "Компани", "Төлөв", "Сүүлд нэвтэрсэн"];
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <div role="radiogroup" aria-label="Хэн" className="flex gap-1 rounded-full bg-ink/[0.05] p-1">
          {([["staff", "Ажилтан"], ["client", "Харилцагч"]] as const).map(([id, label]) => (
            <button key={id} type="button" role="radio" aria-checked={kind === id} onClick={() => setKind(id)} className={`rounded-full px-4 py-1.5 text-sm focus-visible:outline-2 focus-visible:outline-brand ${kind === id ? "bg-paper font-semibold shadow-sm ring-1 ring-line" : "text-ink/70 hover:text-ink"}`}>
              {label} <span className="tabular">{groups[id].length}</span>
            </button>
          ))}
        </div>
        <input value={q} onChange={(e) => setQ(e.target.value)} aria-label="Хэрэглэгч хайх" placeholder="Нэр, имэйл хайх" className={`${FIELD} w-full placeholder:text-ink/65 sm:w-56`} />
        {kind === "staff" && (
          <select value={role} onChange={(e) => setRole(e.target.value)} aria-label="Эрхээр шүүх" className={FIELD}>
            <option value="">Бүх эрх</option>
            {WORK_ROLES.map((r) => (
              <option key={r} value={r}>
                {ROLE_INFO[r].label}
              </option>
            ))}
            <option value="admin">Админ</option>
          </select>
        )}
        <select value={only} onChange={(e) => setOnly(e.target.value)} aria-label="Төлөвөөр шүүх" className={FIELD}>
          <option value="">Бүх төлөв</option>
          {Object.entries(STATE).map(([id, s]) => (
            <option key={id} value={id}>
              {s.label}
            </option>
          ))}
        </select>
        <button type="button" onClick={() => setAdding(true)} className={`${primary} sm:ml-auto`}>
          Хүн урих
        </button>
      </div>
      <p role="status" className="sr-only">
        {shown.length} хэрэглэгч
      </p>
      <div className="overflow-x-auto rounded-3xl border border-ink/10 bg-paper">
        {shown.length === 0 ? (
          <p className="px-5 py-8 text-sm text-ink/65">{groups[kind].length === 0 ? "Бүртгэлтэй хүн алга." : "Тохирох хүн алга."}</p>
        ) : (
          <table aria-label={kind === "staff" ? "Ажилтнууд" : "Харилцагчид"} className="w-full text-left text-sm max-md:block">
            <thead className="text-xs text-ink/70 max-md:sr-only">
              <tr>
                {head.map((h) => (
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
              {shown.map((u) => {
                const s = stateOf(u);
                return (
                  <tr key={u.id} className={`max-md:flex max-md:flex-wrap max-md:items-center max-md:gap-x-3 max-md:gap-y-2 max-md:px-4 max-md:py-4 ${u.active ? "" : "bg-ink/[0.03]"}`}>
                    <th scope="row" className="px-3 py-3 font-normal first:pl-5 max-md:w-full max-md:p-0 max-md:first:pl-0">
                      <span className="block text-[15px] font-semibold break-words">
                        {u.name} {u.id === selfId && <span className="text-xs font-normal text-ink/65">(та)</span>}
                      </span>
                      <span className="block text-[13px] break-all text-ink/65">{u.email}</span>
                    </th>
                    {kind === "client" && <td className={`px-3 py-3 break-words max-md:p-0 ${u.clientName ? "" : "text-warn"}`}>{u.clientName ?? "Компани оноогоогүй"}</td>}
                    {kind === "staff" && (
                      <td className="px-3 py-3 max-md:p-0">
                        <span className={isWorkRole(u.role) ? "" : "text-ink/65"}>{isWorkRole(u.role) ? ROLE_INFO[u.role].label : "–"}</span>
                        {u.admin && <span className="ml-2 inline-block rounded-full border border-ink/20 px-2 py-0.5 text-xs font-semibold">Админ</span>}
                      </td>
                    )}
                    <td className="px-3 py-3 max-md:p-0">
                      <span className={`inline-block rounded-full px-2.5 py-1 text-xs font-semibold whitespace-nowrap ${STATE[s].tone}`}>{STATE[s].label}</span>
                      {s === "invited" && now - Date.parse(u.createdAt) > LINK_DAYS * 86_400_000 && <span className="mt-1 block text-xs text-ink/65">Холбоосны хугацаа дууссан байж магадгүй</span>}
                    </td>
                    {kind === "staff" && (
                      <td className="tabular px-3 py-3 max-md:p-0 max-md:text-[13px] max-md:text-ink/65">
                        {u.open}
                        <span className="md:hidden"> нээлттэй ачаа</span>
                      </td>
                    )}
                    <td className="tabular px-3 py-3 whitespace-nowrap text-ink/65 max-md:p-0 max-md:text-[13px]">{u.lastLoginAt ? when(u.lastLoginAt, now) : "–"}</td>
                    <td className="py-3 pr-5 pl-3 text-right max-md:w-full max-md:p-0 max-md:text-left">
                      <button type="button" onClick={() => setOpenId(u.id)} aria-label={`Удирдах: ${u.name}`} className={quiet}>
                        Удирдах
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
      {kind === "client" && <Firms firms={firms} />}
      {adding && <InviteDialog firms={firms} client={kind === "client"} onClose={closeInvite} />}
      {current && <MemberDialog key={current.id} u={current} self={current.id === selfId} people={list} firms={firms} onClose={() => setOpenId(null)} />}
    </>
  );
}
