"use client";
// What can be done to a shipment. The page shows each control only to those who may use it; the server checks again.

import { useActionState, useState, useTransition } from "react";
import { assignAction, clientAction, dueAction, messageAction, receivedAction, statusAction, type ShipmentState } from "@/app/shipments/actions";
import { csvCode, csvText, saveCsv } from "@/lib/csv";
import { isNatOf } from "@/lib/hs";
import type { Declarant } from "@/lib/coordinate";
import { SHIPMENT_LABEL, type ShipmentItem, type ShipmentStatus } from "@/lib/shipment";
import { primary, quiet } from "./parts";

export const INPUT = "w-full rounded-xl border border-ink/20 bg-paper px-3.5 py-2.5 text-[15px] placeholder:text-ink/65 focus:border-brand focus:outline-2 focus:outline-brand/25";

export const Note = ({ out }: { out: ShipmentState }) => (
  <p role="status" className={`text-sm empty:hidden ${out?.error ? "text-warn" : "text-brand"}`}>
    {out?.error ?? out?.done}
  </p>
);

const SAVE = { status: statusAction, assignee: assignAction, client: clientAction };

/** A choice saved as soon as it is made. */
export function Choice({ id, field, label, value, options }: { id: string; field: keyof typeof SAVE; label: string; value: string; options: { value: string; label: string }[] }) {
  const [pending, start] = useTransition();
  const [out, setOut] = useState<ShipmentState>();
  return (
    <div className="flex flex-col gap-1.5">
      <label className="flex flex-col gap-1.5 text-sm font-medium">
        {label}
        <select value={value} disabled={pending} onChange={(e) => start(async () => setOut(await SAVE[field](id, e.target.value)))} className={INPUT}>
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </label>
      <Note out={out} />
    </div>
  );
}

/** `options`: those this person may set (statusesFor). */
export const StatusChoice = ({ id, value, options }: { id: string; value: ShipmentStatus; options: ShipmentStatus[] }) => (
  <Choice id={id} field="status" label="Төлөв" value={value} options={options.map((s) => ({ value: s, label: SHIPMENT_LABEL[s] }))} />
);

/** The declarant of a shipment, chosen right in a table. The number is how many open shipments each has. */
export function AssignSelect({ id, name, value, current, people }: { id: string; name: string; value: string; /** The name of whoever has it, if they are no longer in the list. */ current?: string | null; people: Declarant[] }) {
  const [pending, start] = useTransition();
  const [out, setOut] = useState<ShipmentState>();
  return (
    <span className="flex flex-col gap-1">
      <select
        aria-label={`Мэдүүлэгч: ${name}`}
        value={value}
        disabled={pending}
        onChange={(e) => start(async () => setOut(await assignAction(id, e.target.value)))}
        className={`w-44 max-w-full truncate rounded-full md:max-xl:w-32 border bg-paper px-3 py-1.5 text-sm focus:border-brand focus:outline-2 focus:outline-brand/25 ${value ? "border-ink/20" : "border-warn/60"}`}
      >
        <option value="">{value ? "Мэдүүлэгчгүй болгох" : "Мэдүүлэгч сонгох"}</option>
        {people.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name} · {p.open} ачаа
          </option>
        ))}
        {value && !people.some((p) => p.id === value) && <option value={value}>{current ?? ""}</option>}
      </select>
      {out?.error && <Note out={out} />}
    </span>
  );
}

/** The deadline. It is saved with a button: a date typed by hand passes through other dates on its way. */
export function DueForm({ id, value }: { id: string; value: string | null }) {
  const [day, setDay] = useState(value ?? "");
  const [pending, start] = useTransition();
  const [out, setOut] = useState<ShipmentState>();
  const save = (d: string) =>
    start(async () => {
      const r = await dueAction(id, d);
      setOut(r);
      if (!r?.error) setDay(d);
    });
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        save(day);
      }}
      className="flex flex-col gap-1.5"
    >
      <label className="flex flex-col gap-1.5 text-sm font-medium">
        Дуусгах хугацаа
        <input type="date" value={day} disabled={pending} onChange={(e) => setDay(e.target.value)} className={INPUT} />
      </label>
      <span className="flex gap-2 empty:hidden">
        {day !== (value ?? "") && day && (
          <button type="submit" disabled={pending} className={quiet}>
            Хугацаа хадгалах
          </button>
        )}
        {value && day === value && (
          <button type="button" disabled={pending} onClick={() => save("")} className="text-[13px] font-semibold text-ink/65 underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-brand">
            Хугацааг арилгах
          </button>
        )}
      </span>
      <Note out={out} />
    </form>
  );
}

/** A declarant takes a shipment nobody works on. */
export function TakeButton({ id, me }: { id: string; me: string }) {
  const [pending, start] = useTransition();
  const [out, setOut] = useState<ShipmentState>();
  return (
    <div className="flex flex-col items-end gap-1">
      <button type="button" disabled={pending} className={quiet} onClick={() => start(async () => setOut(await assignAction(id, me)))}>
        Би авъя
      </button>
      <Note out={out} />
    </div>
  );
}

export function ReceivedButton({ id, messageId, done }: { id: string; messageId: string; done: boolean }) {
  const [pending, start] = useTransition();
  const [out, setOut] = useState<ShipmentState>();
  return (
    <div className="flex flex-col items-end gap-1">
      <button type="button" disabled={pending} className={quiet} onClick={() => start(async () => setOut(await receivedAction(id, messageId, !done)))}>
        {done ? "Буцаах" : "Хүлээж авсан"}
      </button>
      <Note out={out} />
    </div>
  );
}

/** Writes about one shipment, or about one chosen from `ships`. */
export function WriteForm({ id, ships, kind = "message", label, placeholder, button }: { id?: string; ships?: { id: string; name: string }[]; kind?: "message" | "document"; label: string; placeholder?: string; button: string }) {
  const [state, action, pending] = useActionState(messageAction, undefined);
  return (
    <form action={action} className="flex flex-col items-start gap-3">
      <input type="hidden" name="kind" value={kind} />
      {ships ? (
        <label className="flex w-full flex-col gap-1.5 text-sm font-medium">
          Ачаа
          <select name="id" className={INPUT}>
            {ships.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <input type="hidden" name="id" value={id} />
      )}
      <label className="flex w-full flex-col gap-1.5 text-sm font-medium">
        {label}
        {kind === "document" ? (
          <input name="text" required maxLength={1000} defaultValue={state?.text} placeholder={placeholder} className={INPUT} />
        ) : (
          <textarea name="text" required maxLength={1000} rows={3} defaultValue={state?.text} placeholder={placeholder} className={INPUT} />
        )}
      </label>
      <button type="submit" disabled={pending} className={primary}>
        {button}
      </button>
      <Note out={state} />
    </form>
  );
}

/** The codes of a shipment as a file; a product still being checked says so. */
export function DownloadCodes({ name, items }: { name: string; items: ShipmentItem[] }) {
  const save = () =>
    saveCsv(
      `${name.replace(/\.[^.]+$/, "").replace(/[\\/:*?"<>|]/g, "_")} - код.csv`,
      [
        ["Бараа", "БТКУС 6", "БТКУС 8", "Төлөв"].map(csvText).join(","),
        ...items.map((i) => [csvText(i.description), csvCode(i.code), csvCode(isNatOf(i.nat, i.code) ? i.nat : ""), csvText(i.checking ? "Шалгаж байна" : isNatOf(i.nat, i.code) ? "Бэлэн" : "8 оронтой код дутуу")].join(",")),
      ].join("\n"),
    );
  return (
    <button type="button" onClick={save} className={quiet}>
      Код татах (CSV)
    </button>
  );
}
