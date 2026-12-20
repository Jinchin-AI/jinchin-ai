import type { Draft } from "@/lib/draft";
import { outline, pill } from "./styles";

/** An invoice left unfinished in this browser. */
export function DraftOffer({ draft, onOpen, onDrop }: { draft: Draft; onOpen: () => void; onDrop: () => void }) {
  const left = draft.rows.filter((r) => r.state === "check").length + draft.total - draft.rows.length;
  return (
    <section aria-label="Дуусгаагүй нэхэмжлэх" className="flex flex-wrap items-center gap-3 rounded-3xl bg-brand/[0.07] px-6 py-4">
      <p className="min-w-0 flex-1 basis-60 text-[15px] break-words">
        <span className="font-semibold">{draft.upload?.sheet.fileName ?? "Бичсэн бараа"}</span>
        <span className="text-ink/65">{left > 0 ? `, ${left} бараа дуусаагүй` : ", бэлэн"}</span>
      </p>
      <button type="button" onClick={onDrop} className={outline}>
        Устгах
      </button>
      <button type="button" onClick={onOpen} className={`${pill} bg-brand text-on-brand hover:bg-brand-strong`}>
        Үргэлжлүүлэх
      </button>
    </section>
  );
}
