// Picks the 8-digit code from numbers the line states: production year, engine size, octane, alcohol strength, season.
// gaali.mn writes these as ranges in the names of the codes ("2501-3500 см3", "4-6 жил").
import type { NatCode } from "./api";

type Kind = "age" | "cc" | "octane" | "alcohol" | "season";
/** From `min` up to but not including `max`. */
type Range = [min: number, max: number];
type Fact = { value: number; text: string };

const KIND_NAME: Record<Kind, string> = {
  age: "үйлдвэрлэсэн он",
  cc: "хөдөлгүүрийн багтаамж",
  octane: "октаны тоо",
  alcohol: "спиртийн хатуулаг",
  season: "улирал (өвөл эсвэл зун)",
};

const WINTER = 1;
const SUMMER = 2;
const N = "(\\d+(?:[.,]\\d+)?)";
const num = (s: string) => Number(s.replace(",", "."));
const whole = (a: string, b?: string): Range => [num(a), b === undefined ? Infinity : num(b) + 1];

/** How gaali.mn writes the ranges. Several can apply to one code, e.g. its group's and its own. */
const RULES: [Kind, RegExp, (m: RegExpMatchArray) => Range][] = [
  ["age", /хугацаа нь (\d+)\s*-\s*(\d+)\s*жил/g, (m) => whole(m[1], m[2])],
  ["age", /хугацаа нь (\d+) ба түүнээс дээш/g, (m) => whole(m[1])],
  ["cc", /багтаамж нь (\d+)\s*-\s*(\d+)\s*см3/g, (m) => whole(m[1], m[2])],
  ["cc", /багтаамж нь (\d+)\s*см3 ба түүнээс дээш/g, (m) => whole(m[1])],
  ["cc", /багтаамж нь (\d+)\s*см3 ба түүнээс доош/g, (m) => whole("0", m[1])],
  ["octane", /октаны хэмжээ (\d+) болон түүнээс дээш/g, (m) => whole(m[1])],
  ["octane", /октаны хэмжээ (\d+)(?! болон)(?!\d)/g, (m) => whole(m[1], m[1])],
  ["alcohol", new RegExp(`${N}\\s*%\\s*-\\s*${N}\\s*% хүртэл хатуулаг`, "g"), (m) => [num(m[1]), num(m[2])]],
  ["alcohol", new RegExp(`(?<![-\\d.,]\\s*)${N}\\s*% хүртэл хатуулаг`, "g"), (m) => [0, num(m[1])]],
  ["alcohol", new RegExp(`${N}\\s*% (?:ба|болон) түүнээс дээш хатуулаг`, "g"), (m) => [num(m[1]), Infinity]],
  ["alcohol", new RegExp(`${N}\\s*%-иас дээш боловч ${N}%?(?:-иас)? (?:хүртэл|хэтрэхгүй)`, "g"), (m) => [num(m[1]) + 0.001, num(m[2])]],
  ["season", /(?:^|› )Өвлийн/g, () => [WINTER, SUMMER]],
  ["season", /(?:^|› )Зуны/g, () => [SUMMER, 3]],
];

function conditions(n: NatCode): Partial<Record<Kind, Range>> {
  const out: Partial<Record<Kind, Range>> = {};
  for (const [kind, re, range] of RULES)
    for (const m of n.mn.matchAll(re)) {
      const [min, max] = range(m);
      const old = out[kind];
      out[kind] = old ? [Math.max(old[0], min), Math.min(old[1], max)] : [min, max];
    }
  return out;
}

/** The one value that occurs, or null when there is none or they differ. */
function only(values: number[]): number | null {
  const all = new Set(values);
  return all.size === 1 ? [...all][0] : null;
}

const FACTS: Record<Kind, (text: string, now: Date) => Fact | null> = {
  age(text, now) {
    const years = [...text.matchAll(/(?<![\d.,$€¥₮])(?:MY\s?)?((?:19[89]|20\d)\d)(?!\d|[.,]\d|\s?(?:cc|cm|см|mm|мм|kg|кг|kw|кВт|w\b|вт|rpm|mah|km|км|pcs|ширхэг|ш\b))/giu)].map((m) => Number(m[1]));
    const year = only(years.filter((y) => y <= now.getFullYear() + 1));
    return year === null ? null : { value: Math.max(0, now.getFullYear() - year), text: `${year} он` };
  },
  cc(text) {
    const exact = only([...text.matchAll(/(?<![\d.,])(\d{3,4}|\d[,\s]\d{3})\s?(?:cc|cm3|cm³|см3|см³|куб)/giu)].map((m) => Number(m[1].replace(/\D/g, ""))));
    if (exact !== null) return { value: exact, text: `${exact} см³` };
    const litres = only(
      [
        ...text.matchAll(/(?<![\d.,])([1-9](?:[.,]\d)?)\s?(?:l|л|lit(?:er|re)s?|литр\p{L}*)(?!\p{L})/giu),
        ...text.matchAll(/(?<![\d.,])([1-9][.,]\d)\s?-?(?:t|td|d|tdi|tsi|gdi|crdi|v6|v8|turbo|diesel|petrol|gasoline|hybrid|дизель|бензин)(?!\p{L})/giu),
      ].map((m) => num(m[1])),
    );
    return litres === null ? null : { value: Math.round(litres * 1000), text: `${litres} л` };
  },
  octane(text) {
    const n = only(
      [...text.matchAll(/(?:ron|mon|octane|октан\p{L}*|аи|аі|ai|[aа])\s?[-:]?\s?(\d{2,3})(?!\d)/giu), ...text.matchAll(/(?<!\d)(\d{2,3})\s?(?:ron|octane|октан)/giu)]
        .map((m) => Number(m[1]))
        .filter((x) => x >= 70 && x <= 105),
    );
    return n === null ? null : { value: n, text: `октан ${n}` };
  },
  alcohol(text) {
    const found = [...text.matchAll(/(\d{1,2}(?:[.,]\d+)?)\s?(?:%|°|хувь|градус)(\s?(?:vol|alc|abv|об))?/giu)];
    const named = found.filter((m) => m[2] || /(?:alc|abv|vol|хатуулаг|крепость)\D{0,12}$/iu.test(text.slice(0, m.index)));
    const n = only((named.length ? named : found).map((m) => num(m[1])));
    return n === null ? null : { value: n, text: `${n}%` };
  },
  season(text) {
    const winter = /өвл|winter|зимн/iu.test(text);
    const summer = /(?<!\p{L})зун|summer|летн/iu.test(text);
    return winter === summer ? null : { value: winter ? WINTER : SUMMER, text: winter ? "өвлийн" : "зуны" };
  },
};

function read(text: string, nats: NatCode[], now: Date) {
  const codes = nats.map((n) => ({ n, want: conditions(n) }));
  const kinds = (Object.keys(FACTS) as Kind[]).filter((k) => codes.some((c) => c.want[k]));
  const facts: Partial<Record<Kind, Fact>> = {};
  for (const k of kinds) {
    const f = FACTS[k](text, now);
    if (f) facts[k] = f;
  }
  const inside = (f: Fact, [min, max]: Range) => f.value >= min && f.value < max;
  // Not contradicted by anything the line states.
  const fits = codes.filter(({ want }) => kinds.every((k) => !want[k] || !facts[k] || inside(facts[k]!, want[k]!)));
  return { kinds, facts, fits };
}

export type DetailPick = { code: string; /** The details it follows from: ["2022 он", "2.8 л"]. */ facts: string[] };

/** The only code whose every condition is stated in the text and met, or null. */
export function natFromDetails(text: string, nats: NatCode[], now = new Date()): DetailPick | null {
  if (nats.length < 2) return null;
  const { facts, fits } = read(text, nats, now);
  const met = fits.filter(({ n, want }) => {
    const kinds = Object.keys(want) as Kind[];
    // "Бусад" (other) only repeats its group's condition: nothing in the line proves it.
    const other = /^Бусад/.test(n.mn.split(" › ").at(-1) ?? "");
    return !other && kinds.length > 0 && kinds.every((k) => facts[k]);
  });
  if (met.length !== 1) return null;
  return { code: met[0].n.code, facts: (Object.keys(met[0].want) as Kind[]).map((k) => facts[k]!.text) };
}

/** Codes the stated details do not rule out, and the details that would settle the rest. */
export function narrowNats(text: string, nats: NatCode[], now = new Date()): { fits: NatCode[]; missing: string[] } {
  const { kinds, facts, fits } = read(text, nats, now);
  return { fits: fits.map((c) => c.n), missing: kinds.filter((k) => !facts[k] && fits.some((c) => c.want[k])).map((k) => KIND_NAME[k]) };
}
