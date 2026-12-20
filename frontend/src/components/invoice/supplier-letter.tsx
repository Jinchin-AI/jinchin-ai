import { useEffect, useRef, useState } from "react";
import { errorText, supplierQuestions, type SupplierLang } from "@/lib/api";
import { letter, type Asked, type Sent } from "@/lib/supplier-letter";
import { outline, pill } from "./styles";

const LANGS: { id: SupplierLang; label: string }[] = [
  { id: "en", label: "Англи" },
  { id: "zh", label: "Хятад" },
];

/** The questions only the supplier can answer, as one message to copy into an email. */
export function SupplierLetter({ list, onCopied, onClose }: { list: Asked[]; onCopied: (sent: Sent) => void; onClose: () => void }) {
  const [asked] = useState(list); // the message stays as it was when opened
  const [lang, setLang] = useState<SupplierLang>("en");
  const [texts, setTexts] = useState<Partial<Record<SupplierLang, string>>>({});
  const [translated, setTranslated] = useState<Partial<Record<SupplierLang, string[]>>>({});
  const [error, setError] = useState<string | null>(null);
  const [tries, setTries] = useState(0);
  const [copied, setCopied] = useState(false);
  const box = useRef<HTMLDialogElement>(null);
  const missing = texts[lang] === undefined;

  useEffect(() => {
    box.current?.showModal();
  }, []);

  useEffect(() => {
    if (!missing) return;
    let alive = true;
    supplierQuestions(asked.map(({ product, question, answers }) => ({ product, question, answers })), lang)
      .then((q) => {
        if (!alive) return;
        setTranslated((prev) => ({ ...prev, [lang]: q }));
        setTexts((prev) => ({ ...prev, [lang]: letter(asked, q, lang) }));
      })
      .catch((e) => {
        if (alive) setError(errorText(e));
      });
    return () => {
      alive = false;
    };
  }, [asked, lang, missing, tries]);

  /** Copied with the button or by hand: either way these are the questions the reply will answer. */
  const remember = () => onCopied({ list: asked, questions: translated[lang] ?? [], lang });

  async function copy() {
    remember();
    try {
      await navigator.clipboard.writeText(texts[lang] ?? "");
      setCopied(true);
    } catch {
      setError("Хуулж чадсангүй. Текстийг сонгоод өөрөө хуулна уу.");
    }
  }

  return (
    <dialog
      ref={box}
      onClose={onClose}
      aria-labelledby="letter-title"
      className="m-auto w-[min(720px,calc(100vw-2rem))] rounded-3xl bg-paper p-6 text-ink backdrop:bg-black/50"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="letter-title" className="text-xl font-bold">
          Нийлүүлэгчээс асуух
        </h2>
        <div role="radiogroup" aria-label="Захидлын хэл" className="flex gap-1">
          {LANGS.map((l) => (
            <button
              key={l.id}
              type="button"
              role="radio"
              aria-checked={lang === l.id}
              onClick={() => {
                setCopied(false);
                setLang(l.id);
                setError(null);
              }}
              className={`rounded-full px-3.5 py-1.5 text-sm font-semibold ${lang === l.id ? "bg-brand/10 text-brand" : "text-ink/65 hover:bg-ink/5"}`}
            >
              {l.label}
            </button>
          ))}
        </div>
      </div>
      <p className="mt-1 text-sm text-ink/70">{asked.length} барааны асуулт. Хуулж аваад имэйлээр илгээнэ үү. Үнийн мэдээлэл ороогүй.</p>

      {missing ? (
        <div className="my-4 flex h-72 flex-col items-center justify-center gap-3 rounded-xl border border-ink/15 text-sm" aria-live="polite">
          {error ?? "Захидал бэлдэж байна…"}
          {error && (
            <button
              type="button"
              className={outline}
              onClick={() => {
                setError(null);
                setTries((n) => n + 1);
              }}
            >
              Дахин оролдох
            </button>
          )}
        </div>
      ) : (
        <textarea
          aria-label="Захидлын текст"
          onCopy={remember}
          value={texts[lang]}
          onChange={(e) => setTexts((prev) => ({ ...prev, [lang]: e.target.value }))}
          className="my-4 h-72 w-full resize-y rounded-xl border border-ink/20 bg-paper p-4 text-sm leading-relaxed focus:border-brand focus:outline-2 focus:outline-brand/25"
        />
      )}
      {copied && <p role="status" className="mb-3 text-[15px] font-semibold text-brand">Хуулсан. Хариу нь ирэхээр «Нийлүүлэгчийн хариу оруулах» дээр дарна уу.</p>}
      {!missing && error && <p role="alert" className="mb-3 text-sm text-warn">{error}</p>}

      <div className="flex justify-end gap-2">
        <button type="button" onClick={() => box.current?.close()} className={outline}>
          Хаах
        </button>
        <button type="button" onClick={copy} disabled={missing} className={`${pill} bg-brand text-on-brand hover:bg-brand-strong`}>
          {copied ? "Дахин хуулах" : "Хуулах"}
        </button>
      </div>
    </dialog>
  );
}
