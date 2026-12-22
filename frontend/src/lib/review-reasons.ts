// The words staff choose from when a code is handed on or corrected. The keys are stored; the labels may change.

/** Why a declarant hands a code to a senior. */
export const ESCALATE_REASON = {
  material: "Материал, найрлага тодорхойгүй",
  use: "Зориулалт, ажиллагаа тодорхойгүй",
  between: "Хэд хэдэн код тохирч байна",
  ai: "AI-ийн кодтой санал нийлэхгүй",
  rule: "Ангиллын дүрэм, тайлбар эргэлзээтэй",
  other: "Бусад",
} as const;

/** What is still not known about the product. */
export const MISSING_FACT = {
  material: "Материал, найрлага",
  use: "Зориулалт",
  specs: "Техник үзүүлэлт",
  form: "Хэлбэр, боловсруулалт",
  photo: "Зураг",
  papers: "Каталог, баримт",
} as const;

/** Why the code that was sent was wrong. */
export const CHANGE_REASON = {
  material: "Материал, найрлага өөр",
  use: "Зориулалт өөр",
  specific: "Илүү тодорхой код байгаа",
  rule: "Ангиллын дүрэм, тайлбарын дагуу",
  parts: "Иж бүрдэл, эд ангийн ялгаа",
  national: "8 оронтой дэд код буруу",
  facts: "Шинэ мэдээлэл ирсэн",
  other: "Бусад",
} as const;

export type EscalateReason = keyof typeof ESCALATE_REASON;
export type MissingFact = keyof typeof MISSING_FACT;
export type ChangeReason = keyof typeof CHANGE_REASON;

const isKey = <T extends object>(of: T) => (v: unknown): v is keyof T => typeof v === "string" && Object.hasOwn(of, v);
export const isEscalateReason = isKey(ESCALATE_REASON);
export const isMissingFact = isKey(MISSING_FACT);
export const isChangeReason = isKey(CHANGE_REASON);

/** Another 6 digits, or another 8-digit code than the one that was sent. Adding the 8-digit code that was missing corrects nothing. */
export const isCorrection = (sent: { code: string; nat: string | null }, final: { code: string; nat: string | null }) =>
  sent.code !== final.code || (!!sent.nat && sent.nat.startsWith(sent.code) && sent.nat !== final.nat);
