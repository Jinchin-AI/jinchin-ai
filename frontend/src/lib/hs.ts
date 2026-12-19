export function formatCode(hs6: string): string {
  return hs6.length === 6 ? `${hs6.slice(0, 4)}.${hs6.slice(4)}` : hs6;
}

export function formatNatCode(code: string): string {
  if (code.length === 8) return `${code.slice(0, 4)}.${code.slice(4, 6)}.${code.slice(6)}`;
  return formatCode(code);
}

/** A code that can be declared: exactly 8 digits (not a 7-digit gaali.mn heading) under this 6-digit code. */
export function isNatOf(nat: string | null | undefined, hs6: string): nat is string {
  return !!nat && /^\d{6}$/.test(hs6) && /^\d{8}$/.test(nat) && nat.startsWith(hs6);
}

/**
 * The 6-digit code in a supplier's cell ("0901.21.00", "6109100000"), or null.
 * Excel drops the leading zero when the cell is a number (09012100 -> 9012100), so it is put back.
 */
export function supplierHs6(cell: string): string | null {
  const digits = cell.replace(/\D/g, "");
  const head = cell.trim().split(/\D/, 1)[0];
  // Codes have 6, 8 or 10 digits: an odd count, or "901.21", means the zero is gone.
  const lost = !digits.startsWith("0") && (head === digits ? [5, 7, 9].includes(digits.length) : head.length === 3 && digits.length % 2 === 1);
  const full = lost ? `0${digits}` : digits;
  return full.length >= 6 ? full.slice(0, 6) : null;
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
