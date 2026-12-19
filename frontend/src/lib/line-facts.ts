// Quantity, unit, origin and amount of products read from a PDF or picture. These are hidden before the text goes to the
// AI, so they are found again here, in the text that stayed in the browser.
import { invoiceUnit } from "./border";
import { parseAmount } from "./money";
import { originCode } from "./origin";

export type LineFacts = { origin: string; qty: string; unit: string; amount: string };

const NONE: LineFacts = { origin: "", qty: "", unit: "", amount: "" };
const PACKAGE_RE = /^(bags?|ctns?|cartons?|box(?:es)?|sets?|rolls?|drums?|pallets?|bales?|packs?|уут|хайрцаг|багц)$/i;
const words = (s: string): string[] => s.toLowerCase().match(/[\p{L}\d]+(?:\.\d+)?/gu) ?? [];

/** The line without the product's name, so that "2.8L" or "50 kg" in the name is not taken for a quantity. */
function withoutName(line: string, name: string): string {
  const wanted = words(name);
  let next = 0;
  let from = -1;
  let to = -1;
  // The name's words in their order; OCR can miss one or two.
  for (const m of line.matchAll(/[\p{L}\d]+(?:\.\d+)?/gu)) {
    const at = wanted.indexOf(m[0].toLowerCase(), next);
    if (at < 0 || at - next > 2) continue;
    if (from < 0) from = m.index;
    to = m.index + m[0].length;
    next = at + 1;
  }
  return from < 0 ? line : `${line.slice(0, from)} | ${line.slice(to)}`;
}

/** Quantity × price = amount is the only sure sign of which number is which. */
function readNumbers(rest: string): LineFacts {
  const tokens = rest.split(/[\s|[\](){}]+/).filter(Boolean);
  const nums = tokens.flatMap((t, at) => {
    const n = /^[$€¥₮£]?\d[\d.,]*[$€¥₮£]?$/.test(t) ? parseAmount(t.replace(/[.,]$/, "")) : null;
    return n !== null && n > 0 ? [{ at, n, t }] : [];
  });
  const isUnit = (t: string | undefined) => !!t && (invoiceUnit(t) !== null || PACKAGE_RE.test(t));
  // "KG" is also the code of Kyrgyzstan.
  const origin = tokens.map((t) => (/^[A-Z]{2}$|^\p{L}{4,}$/u.test(t) && !isUnit(t) ? originCode(t) : null)).find(Boolean) ?? "";

  let found: { qty: (typeof nums)[0]; amount: (typeof nums)[0] } | null = null;
  for (let i = 0; i < nums.length; i++)
    for (let j = i + 1; j < nums.length; j++)
      for (let k = j + 1; k < nums.length; k++) {
        const [a, b, total] = [nums[i], nums[j], nums[k]];
        if (total.n < 1 || Math.abs(a.n * b.n - total.n) > Math.max(0.02, total.n * 0.002)) continue;
        // The quantity is the one next to a unit, else the whole number, else the first.
        const qty = isUnit(tokens[a.at + 1]) ? a : isUnit(tokens[b.at + 1]) ? b : Number.isInteger(a.n) || !Number.isInteger(b.n) ? a : b;
        if (!found || total.n > found.amount.n) found = { qty, amount: total };
      }
  const qty = found?.qty ?? nums.find((x) => isUnit(tokens[x.at + 1]));
  const unit = qty && isUnit(tokens[qty.at + 1]) ? tokens[qty.at + 1] : (tokens.find(isUnit) ?? "");
  return { origin, qty: qty ? String(qty.n) : "", unit: qty ? unit : "", amount: found ? String(found.amount.n) : "" };
}

/** One entry per product, in the order of the invoice. Empty where the text does not show it clearly. */
export function factsFromText(raw: string, names: string[]): LineFacts[] {
  const lines = raw.split("\n").filter((l) => l.trim());
  const used = new Set<number>();
  let from = 0;
  return names.map((name) => {
    const wanted = [...new Set(words(name))];
    if (wanted.length === 0) return NONE;
    const score = (i: number) => {
      const have = new Set(words(lines[i]));
      return wanted.filter((w) => have.has(w)).length / wanted.length;
    };
    const best = (start: number) => {
      let at = -1;
      for (let i = start; i < lines.length; i++) if (!used.has(i) && score(i) > (at < 0 ? 0.49 : score(at))) at = i;
      return at;
    };
    let at = best(from);
    if (at < 0) at = best(0);
    if (at < 0) return NONE;
    used.add(at);
    from = at + 1;
    const rest = withoutName(lines[at], name);
    const facts = readNumbers(rest);
    // A long name wraps onto the next line, and the numbers can be there.
    if (!facts.amount && !/\d/.test(rest) && at + 1 < lines.length && !used.has(at + 1)) return readNumbers(withoutName(lines[at + 1], name));
    return facts;
  });
}
