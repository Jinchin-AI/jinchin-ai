// A code the broker types by hand, checked against the tariff.
import { codeInfo, errorText, type Candidate } from "./api";
import { formatNatCode } from "./hs";

export type TypedCode = { cand: Candidate; nat: string | null };

/** "8708.99" or "8708.99.00" with its name and 8-digit codes, or in plain words why it cannot be used. */
export async function findCode(typed: string): Promise<TypedCode | string> {
  const digits = typed.replace(/[\s.]/g, "");
  if (!/^(\d{6}|\d{8})$/.test(digits)) return "6 эсвэл 8 оронтой код бичнэ үү.";
  const nat = digits.length === 8 ? digits : null;
  try {
    const [cand] = await codeInfo([digits.slice(0, 6)]);
    const nats = cand?.nat_codes ?? [];
    if (!nats.length || (nat && !nats.some((n) => n.code === nat))) return `БТКУС-д ${formatNatCode(digits)} код алга.`;
    return { cand, nat };
  } catch (e) {
    return errorText(e);
  }
}
