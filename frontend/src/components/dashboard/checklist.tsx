"use client";
// The papers a shipment usually needs. Files are not kept here: it says what was asked for, what came and what is not needed.

import { useState, useTransition } from "react";
import { askPapersAction, paperAction, readAction, receivedAction, type ShipmentState } from "@/app/shipments/actions";
import { notAsked, type Paper, type PaperState } from "@/lib/papers";
import { primary } from "./parts";
import { Note } from "./shipment-forms";

const SAYS: Record<PaperState, { text: string; tone: string }> = {
  none: { text: "Хүсээгүй", tone: "text-ink/65" },
  asked: { text: "Хүссэн, хүлээж байна", tone: "text-warn" },
  told: { text: "Харилцагч илгээсэн гэсэн", tone: "text-warn" },
  in: { text: "Хүлээж авсан", tone: "text-brand-strong" },
  off: { text: "Хэрэггүй", tone: "text-ink/65" },
};
const SMALL = "rounded-full border border-ink/20 px-2.5 py-1 text-xs font-semibold hover:bg-ink/5 focus-visible:outline-2 focus-visible:outline-brand disabled:opacity-50";

export function Checklist({ id, papers, told, edit, client }: { id: string; papers: Paper[]; /** By request, what the client said about sending it. */ told: Record<string, string>; edit: boolean; /** Someone can be asked. */ client: boolean }) {
  const [pending, start] = useTransition();
  const [out, setOut] = useState<ShipmentState>();
  const act = (f: () => Promise<ShipmentState>) => start(async () => setOut(await f()));
  const left = notAsked(papers);
  const got = papers.filter((p) => p.state === "in").length;
  const need = papers.filter((p) => (p.core && p.state !== "off") || p.state === "asked" || p.state === "told" || p.state === "in").length;
  return (
    <div className="flex flex-col gap-3">
      <p className="text-[13px] text-ink/65">
        {got} / {need} ирсэн
      </p>
      <ul aria-label="Бичиг баримтын жагсаалт" className="-my-1 divide-y divide-ink/10">
        {papers.map((p) => {
          const buttons: { label: string; run: () => Promise<ShipmentState> }[] =
            p.state === "none"
              ? [
                  ...(client ? [{ label: "Хүсэх", run: () => askPapersAction(id, [p.key]) }] : []),
                  { label: "Ирсэн", run: () => paperAction(id, p.key, "in") },
                  { label: "Хэрэггүй", run: () => paperAction(id, p.key, "off") },
                ]
              : p.state === "asked" || p.state === "told"
                ? [
                    ...(p.state === "told" ? [{ label: "Ирээгүй", run: () => readAction(id, p.messageId!) }] : []),
                    { label: "Хүлээж авсан", run: () => receivedAction(id, p.messageId!, true) },
                    { label: "Хэрэггүй", run: () => paperAction(id, p.key, "off") },
                  ]
                : [{ label: "Буцаах", run: () => (p.messageId ? receivedAction(id, p.messageId, false) : paperAction(id, p.key, "none")) }];
          return (
            <li key={p.key} className="flex flex-col gap-1.5 py-2.5">
              <p className={`text-[15px] font-semibold ${p.state === "off" ? "text-ink/65" : ""}`}>{p.label}</p>
              <p className={`text-[13px] ${SAYS[p.state].tone}`}>
                {p.state === "none" && !p.core ? "Шаардлагатай бол хүснэ" : SAYS[p.state].text}
                {p.state === "told" && p.messageId && told[p.messageId] && <span className="block text-ink">«{told[p.messageId]}»</span>}
              </p>
              {edit && (
                <span className="flex flex-wrap gap-1.5">
                  {buttons.map((b) => (
                    <button key={b.label} type="button" disabled={pending} aria-label={`${b.label}: ${p.label}`} onClick={() => act(b.run)} className={SMALL}>
                      {b.label}
                    </button>
                  ))}
                </span>
              )}
            </li>
          );
        })}
      </ul>
      {edit && client && left.length > 1 && (
        <button type="button" disabled={pending} onClick={() => act(() => askPapersAction(id, left.map((p) => p.key)))} className={`${primary} self-start`}>
          Дутуу {left.length} баримтыг хүсэх
        </button>
      )}
      {edit && !client && left.length > 0 && <p className="text-[13px] text-ink/65">Баримт хүсэхийн тулд эхлээд харилцагчийг нь сонгоно уу.</p>}
      <Note out={out} />
    </div>
  );
}
