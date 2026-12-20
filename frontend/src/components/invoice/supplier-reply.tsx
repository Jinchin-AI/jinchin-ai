import { useEffect, useRef, useState } from "react";
import { errorText } from "@/lib/api";
import type { CodeLabel } from "@/lib/clarify";
import { maskReply } from "@/lib/reply";
import { CheckIcon } from "../icons";
import { outline, pill } from "./styles";

/** What the reply did to one question. Without an `answer` the supplier did not answer it. */
export type Outcome = {
  line: number;
  product: string;
  question: string;
  answer?: string;
  /** The supplier's own words. */
  quote?: string;
  from?: CodeLabel;
  to?: CodeLabel;
  ready?: boolean;
  /** The answer was read, but the AI could not look for the code again. */
  failed?: boolean;
};

/** Paste the supplier's reply; the AI finds the answers and looks for the codes again. */
export function SupplierReply({ count, onRead, onUndo, onClose }: {
  /** Questions still open. */
  count: number;
  onRead: (masked: string) => Promise<Outcome[]>;
  onUndo: () => void;
  onClose: () => void;
}) {
  const [text, setText] = useState("");
  const [reading, setReading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [list, setList] = useState<Outcome[] | null>(null);
  const box = useRef<HTMLDialogElement>(null);
  const masked = maskReply(text);

  useEffect(() => {
    box.current?.showModal();
  }, []);

  async function read() {
    if (!text.trim() || reading) return;
    setReading(true);
    setError(null);
    try {
      setList(await onRead(masked.text));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setReading(false);
    }
  }

  const answered = list?.filter((o) => o.answer) ?? [];
  const ready = answered.filter((o) => o.ready).length;

  return (
    <dialog
      ref={box}
      onClose={onClose}
      onCancel={(e) => reading && e.preventDefault()}
      aria-labelledby="reply-title"
      className="m-auto max-h-[calc(100dvh-2rem)] w-[min(820px,calc(100vw-2rem))] bg-paper p-6 text-ink backdrop:bg-black/50 sm:p-8"
    >
      {list === null ? (
        <>
          <h2 id="reply-title" className="text-2xl font-semibold tracking-tight">
            Нийлүүлэгчийн хариу
          </h2>
          <p className="mt-2 text-[15px] text-ink/75">Ирсэн имэйлийг бүхэлд нь хуулж тавина уу. Англи, хятад хэл дээр байсан ч болно. AI {count} асуултын хариуг эндээс хайна.</p>
          <textarea
            autoFocus
            aria-label="Нийлүүлэгчийн хариу"
            value={text}
            onChange={(e) => setText(e.target.value)}
            disabled={reading}
            spellCheck={false}
            className="mt-5 h-64 w-full resize-y border border-ink/25 bg-paper p-4 text-[15px] leading-relaxed focus:border-brand focus:outline-2 focus:outline-brand/25 disabled:opacity-60"
          />
          <details className="mt-2 text-sm text-ink/70">
            <summary className="cursor-pointer">Үнэ, гарын үсэг, холбоо барих мэдээллийг нуугаад AI-д илгээнэ. Илгээх бичвэрийг харах</summary>
            <pre className="mt-2 max-h-48 overflow-auto bg-ink/5 p-3 font-sans text-[13px] whitespace-pre-wrap">{masked.text || "Хариугаа тавихад энд харагдана."}</pre>
          </details>
          {error && (
            <p role="alert" className="mt-3 text-[15px] text-warn">
              {error}
            </p>
          )}
          <div className="mt-6 flex flex-wrap items-center justify-end gap-3">
            {reading && (
              <p role="status" className="mr-auto text-[15px] text-brand">
                Хариуг уншиж, кодуудыг дахин тодорхойлж байна…
              </p>
            )}
            <button type="button" disabled={reading} onClick={() => box.current?.close()} className={outline}>
              Болих
            </button>
            <button type="button" disabled={reading || !text.trim()} onClick={read} className={`${pill} bg-brand text-on-brand hover:bg-brand-strong`}>
              Хариуг уншуулах
            </button>
          </div>
        </>
      ) : (
        <>
          <h2 id="reply-title" className="text-2xl font-semibold tracking-tight">
            {answered.length === 0
              ? "Хариулт олдсонгүй"
              : `${list.length} асуултаас ${answered.length} асуултад хариулсан байна`}
          </h2>
          <p className="mt-2 text-[15px] text-ink/75">
            {answered.length === 0
              ? "Энэ бичвэрт асуултын хариулт алга. Нийлүүлэгчээс дахин асуух эсвэл хариултаа өөрөө оруулна уу."
              : ready > 0
                ? `${ready} барааны код бэлэн боллоо. AI нийлүүлэгчийн бичсэн үгийг зөв ойлгосон эсэхийг харна уу.`
                : "Хариултыг уншлаа. Гэхдээ эдгээр барааг шалгах хэрэгтэй хэвээр байна."}
          </p>
          <ol className="mt-5 border-t border-ink/15">
            {list.map((o, i) => (
              <li key={o.line} style={{ animationDelay: `${i * 140}ms` }} className="anim-row-in grid grid-cols-[2rem_minmax(0,1fr)] gap-x-2 border-b border-ink/15 py-4 text-[15px]">
                <span className="tabular text-ink/60">{o.line}</span>
                <div className="min-w-0">
                  <p className="font-semibold break-words">{o.product}</p>
                  {o.answer ? (
                    <>
                      <p className="mt-1 break-words">
                        {o.answer} <q className="text-ink/65">{o.quote}</q>
                      </p>
                      {o.failed ? (
                        <p className="mt-1 text-warn">Кодыг дахин тодорхойлж чадсангүй. Энэ хариултыг асуултын хэсэгт өөрөө оруулна уу.</p>
                      ) : (
                        <p className="mt-1 break-words">
                          {o.from && o.to && o.from.code !== o.to.code && (
                            <>
                              <s className="tabular text-ink/55">{o.from.code}</s> <span aria-hidden>→</span>{" "}
                            </>
                          )}
                          <span className="tabular font-semibold">{o.to?.code}</span> <span className="text-ink/70">{o.to?.name}</span>{" "}
                          {o.ready ? (
                            <span className="inline-flex items-center gap-1 font-semibold text-brand">
                              <CheckIcon /> Бэлэн
                            </span>
                          ) : (
                            <span className="font-semibold text-warn">Шалгах</span>
                          )}
                        </p>
                      )}
                    </>
                  ) : (
                    <p className="mt-1 text-warn">Хариулаагүй: {o.question}</p>
                  )}
                </div>
              </li>
            ))}
          </ol>
          <div className="mt-6 flex flex-wrap justify-end gap-3">
            {answered.some((o) => !o.failed) && (
              <button
                type="button"
                onClick={() => {
                  onUndo();
                  setList(null);
                }}
                className={outline}
              >
                Өөрчлөлтийг буцаах
              </button>
            )}
            <button type="button" onClick={() => box.current?.close()} className={`${pill} bg-brand text-on-brand hover:bg-brand-strong`}>
              Үргэлжлүүлэх
            </button>
          </div>
        </>
      )}
    </dialog>
  );
}
