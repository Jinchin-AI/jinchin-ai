// HS code helpers. Codes arrive as 6 digits ("610910"); passage text is
// "Chapter text > Heading text > Subheading text" (outputs/hs6_passages.csv).

/** "610910" -> "6109.10" */
export function formatCode(hs6: string): string {
  return hs6.length === 6 ? `${hs6.slice(0, 4)}.${hs6.slice(4)}` : hs6;
}

export type PathStep = { level: string; code: string; text: string };

export function codePath(hs6: string, text: string): PathStep[] {
  const [chapter = "", heading = "", sub = ""] = text.split(" > ");
  return [
    { level: "Бүлэг", code: hs6.slice(0, 2), text: chapter },
    { level: "Зүйл", code: hs6.slice(0, 4), text: heading },
    { level: "Дэд зүйл", code: formatCode(hs6), text: sub },
  ];
}

/** Last, most specific part of the passage text. */
export function leafText(text: string): string {
  const parts = text.split(" > ");
  return parts[parts.length - 1];
}

/** Agent confidence threshold: below this a broker must check the item. */
export const REVIEW_THRESHOLD = 0.7;
