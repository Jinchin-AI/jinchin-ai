export function formatCode(hs6: string): string {
  return hs6.length === 6 ? `${hs6.slice(0, 4)}.${hs6.slice(4)}` : hs6;
}

export function formatNatCode(code: string): string {
  if (code.length === 8) return `${code.slice(0, 4)}.${code.slice(4, 6)}.${code.slice(6)}`;
  return formatCode(code);
}

export type PathStep = { level: string; code: string; text: string };

export function codePath(hs6: string, text: string): PathStep[] {
  const parts = text.split(" > ");
  const chapter = parts[0] ?? "";
  const heading = parts[1] ?? "";
  const sub = parts.slice(2).join(" › ");
  return [
    { level: "Бүлэг", code: hs6.slice(0, 2), text: chapter },
    { level: "Зүйл", code: hs6.slice(0, 4), text: heading },
    { level: "Дэд зүйл", code: formatCode(hs6), text: sub },
  ];
}

export function leafText(text: string): string {
  const parts = text.split(" > ");
  return parts[parts.length - 1];
}

export const TAX_LABEL: Record<string, string> = {
  IMPORT_VAT: "НӨАТ",
  FAVORITE_DUTY: "Нэн тааламжтай",
  IMPORT_EXCISE_DUTY: "Онцгой татвар",
  PREFERENTIAL_TAX: "Хөнгөлөлттэй",
  APTA: "APTA",
  EXPORT_DUTY: "Экспортын татвар",
  EXPORT_VAT: "Экспортын НӨАТ",
};

export function gaaliUrl(gaaliId: string | null | undefined): string {
  return gaaliId ? `https://gaali.mn/hscode/detail/mn/${gaaliId}` : "https://gaali.mn/hscode/mn";
}

/** Below this the code always needs the clerk (same floor as backend/agent.py). */
export const REVIEW_THRESHOLD = 0.7;
