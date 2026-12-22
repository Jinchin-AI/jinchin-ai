// The tariff's own list of 8-digit codes, so the server never keeps a code that does not exist.
// Made from the same data the AI searches: python -m training.nat_codes.
import table from "../../data/nat-codes.json" with { type: "json" };

const codes = table as Record<string, string>;

/** Every 8-digit code under these 6 digits; empty when the tariff has no such code. */
export const natsOf = (hs6: string): string[] => (Object.hasOwn(codes, hs6) ? (codes[hs6].match(/../g) ?? []).map((end) => hs6 + end) : []);

/** The 8-digit code that belongs with these 6: the given one if it is real, or the only one there is. Null: a person has to choose. */
export function natFor(hs6: string, nat: string | null | undefined): string | null {
  const all = natsOf(hs6);
  return nat && all.includes(nat) ? nat : all.length === 1 ? all[0] : null;
}
