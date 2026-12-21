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

/** The text line of each product, in the order of the invoice: its index in `lines`, or -1. */
function lineOf(lines: string[], names: string[]): number[] {
  const used = new Set<number>();
  let from = 0;
  return names.map((name) => {
    const wanted = [...new Set(words(name))];
    if (wanted.length === 0) return -1;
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
    if (at < 0) return -1;
    used.add(at);
    from = at + 1;
    return at;
  });
}

/** One entry per product, in the order of the invoice. Empty where the text does not show it clearly. */
export function factsFromText(raw: string, names: string[]): LineFacts[] {
  const lines = raw.split("\n").filter((l) => l.trim());
  const found = lineOf(lines, names);
  return names.map((name, k) => {
    const at = found[k];
    if (at < 0) return NONE;
    const rest = withoutName(lines[at], name);
    const facts = readNumbers(rest);
    // A long name wraps onto the next line, and the numbers can be there.
    if (!facts.amount && !/\d/.test(rest) && at + 1 < lines.length && !found.includes(at + 1)) return readNumbers(withoutName(lines[at + 1], name));
    return facts;
  });
}

export type LineWeights = { net: number | null; gross: number | null; packages: number | null };

const NO_WEIGHTS: LineWeights = { net: null, gross: null, packages: null };
const NUM = "(\\d[\\d.,]*)";
const NET_LABEL = /(?<!\p{L})(?:n\.?\s?w\.?|net(?:\s*weight)?|нетто|цэвэр(?:\s*жин)?)(?!\p{L})/iu;
const GROSS_LABEL = /(?<!\p{L})(?:g\.?\s?w\.?|gross(?:\s*weight)?|брутто|бохир(?:\s*жин)?)(?!\p{L})/iu;
const PACKAGE_LABEL =
  /(?<!\p{L})(?:ctns?|cartons?|pkgs?|packages?|boxes|bags?|pallets?|bundles?|bdls?|rolls?|drums?|bales?|cases?|crates?|sacks?|хайрцаг|уут|боодол|мест)(?!\p{L})/iu;
const OTHER_LABEL = /(?<!\p{L})(?:q'?ty|quantity|pcs|cbm|meas(?:urement)?|volume|m3|тоо|price|amount|unit price|үнэ|дүн)(?!\p{L})/iu;
const KG_AFTER = new RegExp(`${NUM}\\s*(?:kgs?|кг)(?!\\p{L})`, "giu");
const PACKAGES_AFTER = new RegExp(`${NUM}\\s*${PACKAGE_LABEL.source.replace("(?<!\\p{L})", "")}`, "iu");
const after = (label: RegExp) => new RegExp(`${label.source}\\s*[:=]?\\s*${NUM}`, "iu");
const num = (s: string | undefined) => (s ? parseAmount(s.replace(/[.,]$/, "")) : null);

/** The packing-list columns that hold numbers, in the order of the header line: "QTY  CTNS  N.W.  G.W.  CBM". */
function numberColumns(lines: string[]): (keyof LineWeights | null)[] | null {
  for (const l of lines.slice(0, 60)) {
    const cells = l.split(/\s{2,}|\t/).filter(Boolean);
    const kinds = cells.map((c) =>
      NET_LABEL.test(c) ? "net" : GROSS_LABEL.test(c) ? "gross" : PACKAGE_LABEL.test(c) && !/no\.?$|№/i.test(c) ? "packages" : OTHER_LABEL.test(c) ? "other" : null,
    );
    if (kinds.includes("net") && kinds.includes("gross")) return kinds.filter((k) => k !== null).map((k) => (k === "other" ? null : k));
  }
  return null;
}

function readWeights(rest: string, columns: (keyof LineWeights | null)[] | null): LineWeights {
  const out: LineWeights = { ...NO_WEIGHTS };
  const net = rest.match(after(NET_LABEL));
  const gross = rest.match(after(GROSS_LABEL));
  if (net) out.net = num(net[1]);
  if (gross) out.gross = num(gross[1]);
  if (out.net == null && out.gross == null) {
    const kg = [...rest.matchAll(KG_AFTER)].map((m) => num(m[1])).filter((n): n is number => n != null);
    // Net comes first and is never above gross.
    if (kg.length >= 2) [out.net, out.gross] = [Math.min(kg[0], kg[1]), Math.max(kg[0], kg[1])];
  }
  const pk = rest.match(PACKAGES_AFTER);
  if (pk) out.packages = num(pk[1]);
  if (columns && out.net == null && out.gross == null) {
    const nums = rest.split(/[\s|]+/).filter((t) => /^\d[\d.,]*$/.test(t)).map((t) => num(t));
    if (nums.length === columns.length)
      columns.forEach((k, i) => {
        if (k && out[k] == null) out[k] = nums[i];
      });
  }
  return out;
}

/** Net and gross weight (kg) and packages of each product on a packing list read from a PDF or picture. */
export function weightsFromText(raw: string, names: string[]): LineWeights[] {
  const lines = raw.split("\n").filter((l) => l.trim());
  const columns = numberColumns(lines);
  const found = lineOf(lines, names);
  return names.map((name, k) => (found[k] < 0 ? NO_WEIGHTS : readWeights(withoutName(lines[found[k]], name), columns)));
}
