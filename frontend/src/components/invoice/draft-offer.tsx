import { KEEP_DAYS, type Draft } from "@/lib/draft";
import { outline, pill } from "./styles";

/** An invoice left unfinished in this browser. */
export function DraftOffer({ draft, onOpen, onDrop }: { draft: Draft; onOpen: () => void; onDrop: () => void }) {
  const left = draft.rows.filter((r) => r.state === "check").length + draft.total - draft.rows.length;
  const when = new Date(draft.at).toLocaleString("sv-SE", { dateStyle: "short", timeStyle: "short" });
  return (
    <section aria-label="Дуусгаагүй нэхэмжлэх" className="flex flex-wrap items-center gap-x-6 gap-y-3 rounded-3xl bg-brand/[0.07] px-6 py-5">
      <div className="min-w-0 flex-1 basis-72">
        <p className="truncate text-[17px] font-semibold">{draft.upload?.sheet.fileName ?? "Бичиж оруулсан жагсаалт"}</p>
        <p className="tabular mt-0.5 text-sm text-ink/70">
          {draft.total} бараа, {left > 0 ? `үүнээс ${left} нь дуусаагүй` : "бүгд бэлэн"}. Сүүлд {when}-д ажилласан.
        </p>
        <p className="mt-0.5 text-xs text-ink/60">Зөвхөн энэ браузерт {KEEP_DAYS} хоног хадгална.</p>
      </div>
      <button type="button" onClick={onDrop} className={outline}>
        Устгах
      </button>
      <button type="button" onClick={onOpen} className={`${pill} bg-brand text-on-brand hover:bg-brand-strong`}>
        Үргэлжлүүлэх
      </button>
    </section>
  );
}
