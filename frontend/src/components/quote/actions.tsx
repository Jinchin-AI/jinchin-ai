"use client";
// What can be done with a quote that was sent. The server checks each again.

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { convertAction, statusAction } from "@/app/quotes/actions";
import type { Declarant } from "@/lib/coordinate";
import type { QuoteStatus } from "@/lib/quote";
import { primary, quiet } from "../dashboard/parts";
import { INPUT } from "../dashboard/shipment-forms";

const LOST = "Сервертэй холбогдож чадсангүй. Дахин оролдоно уу.";

export function QuoteButtons({ id, status, change, made }: { id: string; status: QuoteStatus; change: boolean; /** It is a shipment already. */ made: boolean }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string>();
  const set = (to: QuoteStatus) => start(async () => setError((await statusAction(id, to).catch(() => ({ error: LOST }))).error));
  return (
    <div className="flex flex-col items-end gap-2 max-sm:items-start print:hidden">
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => window.print()} className={quiet}>
          Хэвлэх, PDF
        </button>
        <Link href={`/quotes/new?copy=${id}`} className={quiet}>
          Хуулбарлах
        </Link>
        {change && !made && status !== "sent" && (
          <button type="button" disabled={pending} onClick={() => set("sent")} className={quiet}>
            Хариуг буцаах
          </button>
        )}
        {change && status === "sent" && (
          <>
            <button type="button" disabled={pending} onClick={() => set("declined")} className={quiet}>
              Татгалзсан
            </button>
            <button type="button" disabled={pending} onClick={() => set("accepted")} className={primary}>
              Зөвшөөрсөн
            </button>
          </>
        )}
      </div>
      {error && (
        <p role="alert" className="text-sm text-warn">
          {error}
        </p>
      )}
    </div>
  );
}

/** An accepted quote becomes a shipment. */
export function ConvertForm({ id, client, clients, declarants }: { id: string; /** The registered customer it is for. */ client: string | null; clients: { id: string; name: string }[]; declarants: Declarant[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const label = "flex min-w-0 flex-col gap-1.5 text-sm font-medium";
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        const get = (k: string) => String(f.get(k) ?? "");
        setBusy(true);
        setError(undefined);
        const out = await convertAction(id, { clientId: get("client"), declarant: get("declarant"), due: get("due") }).catch(() => ({ error: LOST, shipment: undefined }));
        if (out.shipment) return router.push(`/shipments/${out.shipment}`);
        setError(out.error);
        setBusy(false);
      }}
      className="flex flex-col gap-4"
    >
      <div className="grid gap-3 sm:grid-cols-3">
        {!client && (
          <label className={label}>
            Харилцагч
            <select name="client" required defaultValue="" className={INPUT}>
              <option value="">Сонгоно уу</option>
              {clients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className={label}>
          Мэдүүлэгч
          <select name="declarant" defaultValue="" className={INPUT}>
            <option value="">Дараа сонгоно</option>
            {declarants.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} · {p.open} ачаа
              </option>
            ))}
          </select>
        </label>
        <label className={label}>
          Дуусгах хугацаа (заавал биш)
          <input type="date" name="due" className={INPUT} />
        </label>
      </div>
      {!client && (
        <p className="text-[13px] text-ink/65">
          Жагсаалтад байхгүй бол эхлээд{" "}
          <Link href="/customers?new=1" className="font-semibold text-brand underline-offset-4 hover:underline">
            харилцагчаа бүртгэнэ
          </Link>
          .
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-warn">
          {error}
        </p>
      )}
      <button type="submit" disabled={busy} className={`${primary} self-start`}>
        {busy ? "Үүсгэж байна…" : "Ачаа үүсгэх"}
      </button>
    </form>
  );
}
