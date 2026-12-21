"use client";

import { useState } from "react";
import { KEEP_DAYS, type Shipment } from "@/lib/draft";
import { outline, pill } from "./styles";

/** Shown first; the rest open on request. */
const FIRST = 4;

const UB = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Ulaanbaatar", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false });

function parts(t: number) {
  const p = Object.fromEntries(UB.formatToParts(t).map((x) => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, md: `${p.month}/${p.day}`, hm: `${p.hour}:${p.minute}` };
}

/** "Өнөөдөр 14:32", "Өчигдөр 09:05", "12/18 16:40", in Ulaanbaatar time. */
export function when(at: number, now = Date.now()): string {
  const a = parts(at);
  if (a.day === parts(now).day) return `Өнөөдөр ${a.hm}`;
  if (a.day === parts(now - 86_400_000).day) return `Өчигдөр ${a.hm}`;
  return `${a.md} ${a.hm}`;
}

/** Invoices worked on in this browser: open one to go on, or delete it. */
export function ShipmentList({ list, onOpen, onDrop }: { list: Shipment[]; onOpen: (id: string) => void; onDrop: (id: string) => void }) {
  const [all, setAll] = useState(false);
  if (list.length === 0) return null;
  const shown = all ? list : list.slice(0, FIRST);
  return (
    <section aria-label="Сүүлд оруулсан нэхэмжлэх" className="flex flex-col gap-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 px-1">
        <h2 className="text-sm font-bold">Сүүлд оруулсан нэхэмжлэх</h2>
        <p className="text-xs text-ink/60">Энэ компьютерт {KEEP_DAYS} хоног хадгална</p>
      </div>
      <ul className="overflow-hidden rounded-3xl bg-ink/[0.03] p-1.5">
        {shown.map((s, k) => {
          const first = k === 0 && s.open > 0;
          return (
            <li
              key={s.id}
              className={`flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl px-4 py-3 ${first ? "bg-brand/[0.07]" : ""} ${k > 0 ? "mt-1" : ""}`}
            >
              <div className="min-w-0 flex-1 basis-56">
                <p className="truncate text-[15px] font-semibold">{s.name}</p>
                <p className="tabular text-xs text-ink/65">
                  {when(s.at)} · {s.products} бараа · {s.open > 0 ? <span className="text-warn">{s.open} дуусаагүй</span> : <span className="text-brand">бүх код бэлэн</span>}
                  {s.packing && " · жагсаалт тулгасан"}
                </p>
              </div>
              <button type="button" onClick={() => onDrop(s.id)} aria-label={`${s.name} устгах`} className="text-sm text-ink/60 underline-offset-4 hover:text-warn hover:underline">
                Устгах
              </button>
              <button
                type="button"
                onClick={() => onOpen(s.id)}
                className={first ? `${pill} bg-brand text-on-brand hover:bg-brand-strong` : outline}
              >
                {first ? "Үргэлжлүүлэх" : "Нээх"}
              </button>
            </li>
          );
        })}
      </ul>
      {list.length > FIRST && (
        <button type="button" onClick={() => setAll((v) => !v)} className="self-start px-1 text-[13px] font-semibold text-brand underline-offset-4 hover:underline">
          {all ? "Цөөнийг харуулах" : `Бүгдийг харах (${list.length})`}
        </button>
      )}
    </section>
  );
}
