import { useEffect, useRef, useState } from "react";
import { formatCode, formatNatCode } from "@/lib/hs";
import type { Row } from "@/lib/rows";
import { AlertIcon } from "../icons";
import { outline, pill } from "./styles";

const INPUT = "w-full rounded-xl border border-ink/20 bg-paper px-3.5 py-2.5 text-[15px] placeholder:text-ink/65 focus:border-brand focus:outline-2 focus:outline-brand/25";

/** The step between the AI's result and the declarant: what will be sent, in full, and one button that sends it. */
export function SubmitDialog({ rows, source, onSend, onClose }: {
  rows: Row[];
  source: string;
  /** Null when it was sent, otherwise why not. */
  onSend: (name: string, note: string) => Promise<string | null>;
  onClose: () => void;
}) {
  const box = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState(() => source.replace(/\.[a-z0-9]{2,5}$/i, ""));
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const open = rows.filter((r) => r.state === "check").length;

  useEffect(() => {
    box.current?.showModal();
  }, []);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    const why = await onSend(name.trim() || source, note.trim());
    if (why === null) return box.current?.close();
    setError(why);
    setBusy(false);
  }

  return (
    <dialog
      ref={box}
      onClose={onClose}
      onCancel={(e) => busy && e.preventDefault()}
      aria-labelledby="submit-title"
      className="m-auto w-[min(600px,calc(100vw-2rem))] rounded-3xl bg-paper p-6 text-ink backdrop:bg-black/50"
    >
      <form onSubmit={send} className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <h2 id="submit-title" className="text-xl font-bold">
            Мэдүүлэгчид илгээх
          </h2>
          <p className="text-[15px] text-ink/70">
            Мэдүүлэгч {rows.length} барааны кодыг шалгана.
            {open > 0 && ` Үүнээс ${open} бараанд хариулаагүй асуулт байна. Тэдгээрийг мэдүүлэгч шийднэ, эсвэл танаас асууна.`}
          </p>
        </div>
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          Ачааны нэр
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={200} required className={INPUT} />
        </label>
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          Мэдүүлэгчид бичих зүйл (заавал биш)
          <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} rows={2} className={INPUT} />
        </label>
        <details className="rounded-2xl bg-ink/[0.03] px-4 py-3">
          <summary className="cursor-pointer text-sm font-semibold focus-visible:outline-2 focus-visible:outline-brand">Илгээх мэдээллийг харах</summary>
          <p className="mt-2 text-[13px] text-ink/70">Доорх нэр, код, AI-ийн тайлбар, асуултад нь өгсөн таны хариулт илгээгдэнэ. Нэхэмжлэхийн файл өөрөө илгээгдэхгүй.</p>
          <ul tabIndex={0} aria-label="Илгээх бараа" className="mt-2 max-h-44 divide-y divide-ink/10 overflow-y-auto text-sm focus-visible:outline-2 focus-visible:outline-brand">
            {rows.map((r, i) => (
              <li key={i} className="flex items-baseline justify-between gap-3 py-1.5">
                <span className="min-w-0 break-words">{r.source}</span>
                <span className="tabular shrink-0 font-semibold">{r.nat ? formatNatCode(r.nat) : formatCode(r.code)}</span>
              </li>
            ))}
          </ul>
        </details>
        <p className="text-[13px] text-ink/70">Илгээсний дараа жагсаалтыг эндээс өөрчлөх боломжгүй. Нэмэлт, өөрчлөлтөө мэдүүлэгчид бичнэ.</p>
        {error && (
          <p role="alert" className="flex items-start gap-2 text-sm text-warn">
            <AlertIcon className="mt-0.5 size-4 shrink-0" /> {error}
          </p>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" disabled={busy} onClick={() => box.current?.close()} className={`${outline} px-5 py-2.5`}>
            Буцах
          </button>
          <button type="submit" disabled={busy} className={`${pill} bg-brand text-on-brand hover:bg-brand-strong`}>
            {busy ? "Илгээж байна…" : `${rows.length} бараа илгээх`}
          </button>
        </div>
      </form>
    </dialog>
  );
}
