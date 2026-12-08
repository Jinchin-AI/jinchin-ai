import { REVIEW_THRESHOLD } from "@/lib/hs";
import { AlertIcon, CheckIcon } from "./icons";

/**
 * Confidence is never shown by colour alone: icon + word (+ number when known).
 * v0.1 returns confidence = null and needs_review = true, so it shows "Шалгах".
 */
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
      ? "Итгэлийн түвшинг AI агент тооцно (дараагийн хувилбар). Одоогоор зуучлагч шалгана."
      : `Итгэлийн түвшин ${confidence.toFixed(2)}; 0.70-аас доош бол зуучлагч шалгана.`;

  return (
    <span
      title={title}
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-[5px] text-[13px] font-semibold ${tone}`}
    >
      {ok ? <CheckIcon /> : <AlertIcon />}
      {ok ? "Итгэлтэй" : "Шалгах"}
      {confidence !== null && <span className="tabular">{confidence.toFixed(2)}</span>}
    </span>
  );
}
