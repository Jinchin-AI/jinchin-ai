"use client";
// Asking the client and answering. The page shows each form only to those who may use it; the server checks again.

import { useActionState, useState, useTransition } from "react";
import { answerAction, askAction, readAction, receivedAction, type ShipmentState } from "@/app/shipments/actions";
import { primary, quiet } from "./parts";
import { INPUT, Note } from "./shipment-forms";

/** The client's answer to a question, or word that a paper was sent. */
export function AnswerForm({ id, messageId, kind }: { id: string; messageId: string; kind: "question" | "document" }) {
  const [state, action, pending] = useActionState(answerAction, undefined);
  return (
    <form action={action} className="flex w-full flex-col items-start gap-2.5">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="message" value={messageId} />
      <label className="flex w-full flex-col gap-1.5 text-sm font-medium">
        {kind === "question" ? "Таны хариу" : "Хэрхэн илгээсэн бэ?"}
        {kind === "question" ? (
          <textarea name="text" required maxLength={1000} rows={2} defaultValue={state?.text} className={INPUT} />
        ) : (
          <input name="text" required maxLength={1000} defaultValue={state?.text} placeholder="Жишээ нь: мэдүүлэгчийн имэйлээр илгээсэн" className={INPUT} />
        )}
      </label>
      <button type="submit" disabled={pending} className={primary}>
        {pending ? "Илгээж байна…" : kind === "question" ? "Хариу илгээх" : "Илгээснээ мэдэгдэх"}
      </button>
      <Note out={state} />
    </form>
  );
}

/** Staff ask about one product or the whole shipment. */
export function AskForm({ id, items }: { id: string; items: string[] }) {
  const [state, action, pending] = useActionState(askAction, undefined);
  return (
    <form action={action} className="flex flex-col items-start gap-3">
      <input type="hidden" name="id" value={id} />
      <label className="flex w-full min-w-0 flex-col gap-1.5 text-sm font-medium">
        Юуны тухай
        <select name="line" className={INPUT}>
          <option value="">Бүх ачааны тухай</option>
          {items.map((t, i) => (
            <option key={i} value={i}>
              {i + 1}. {t.slice(0, 80)}
            </option>
          ))}
        </select>
      </label>
      <label className="flex w-full flex-col gap-1.5 text-sm font-medium">
        Харилцагчаас асуух
        <textarea name="text" required maxLength={1000} rows={2} defaultValue={state?.text} placeholder="Жишээ нь: Цүнхний гадна тал арьс уу, хиймэл материал уу?" className={INPUT} />
      </label>
      <button type="submit" disabled={pending} className={primary}>
        Асуулт илгээх
      </button>
      <Note out={state} />
    </form>
  );
}

const DO = {
  read: { label: "Уншсан", run: readAction },
  absent: { label: "Ирээгүй", run: readAction },
  close: { label: "Асуултыг хаах", run: (id: string, m: string) => receivedAction(id, m, true) },
};

/** One click by staff on a question or paper. */
export function MarkButton({ id, messageId, what }: { id: string; messageId: string; what: keyof typeof DO }) {
  const [pending, start] = useTransition();
  const [out, setOut] = useState<ShipmentState>();
  return (
    <span className="flex flex-col items-end gap-1">
      <button type="button" disabled={pending} className={quiet} onClick={() => start(async () => setOut(await DO[what].run(id, messageId)))}>
        {DO[what].label}
      </button>
      <Note out={out} />
    </span>
  );
}
