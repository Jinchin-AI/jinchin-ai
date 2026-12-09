import { REVIEW_THRESHOLD } from "@/lib/hs";
import { AlertIcon, CheckIcon } from "./icons";

/** Icon + word, never colour alone; the number stays in the tooltip. */
export function ConfidenceBadge({
  confidence,
  needsReview,
}: {
  confidence: number | null;
  needsReview: boolean;
}) {
  const ok = confidence !== null ? confidence >= REVIEW_THRESHOLD : !needsReview;
  const tone = ok ? "bg-brand/10 text-brand" : "bg-warn/10 text-warn";
  const title =
    confidence === null
      ? "Кодыг нягталж баталгаажуулна уу."
      : `Тохирох магадлал ${Math.round(confidence * 100)}% (70%-иас доош бол гараар нягтална).`;

  return (
    <span
      title={title}
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-[5px] text-[13px] font-semibold ${tone}`}
    >
      {ok ? <CheckIcon /> : <AlertIcon />}
      {ok ? "Бэлэн" : "Шалгах"}
    </span>
  );
}
