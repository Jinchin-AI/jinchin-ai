// Can this shipment cross the border? What stops each product, and what papers to prepare.
import type { RowCost } from "./cost";
import { dice, tokens } from "./memory";
import { netAboveGross, qtyDiff, weightsOf, type Packing } from "./packing";
import { codeFlags, declQuantity, natsFor, type Row } from "./rows";
import type { Flag } from "./border";

export type IssueKind =
  | "code"
  | "nat"
  | "qty"
  | "value"
  | "weight"
  | "unlisted"
  | "packqty"
  | "netgross"
  | "extra"
  | Flag
  | "supplier"
  | "consistency"
  | "certificate";

export type Issue = {
  kind: IssueKind;
  title: string;
  /** What to do about it. */
  fix: string;
  /** The product cannot be declared until this is solved. */
  blocking: boolean;
  /** `index`: the invoice product; null for a packing-list line that is on no invoice row. */
  items: { index: number | null; name: string }[];
  /** MNT a certificate of origin would save, for "certificate". */
  saves?: number;
};

const TEXT: Record<IssueKind, { title: string; fix: string; blocking: boolean }> = {
  code: { title: "Код батлагдаагүй", fix: "Асуултад хариулж эсвэл кодыг шалгаж батална.", blocking: true },
  nat: { title: "8 оронтой код сонгоогүй", fix: "Мэдүүлэгт бичих 8 оронтой кодыг сонгоно.", blocking: true },
  qty: { title: "Мэдүүлгийн нэгжээр тоо алга", fix: "Тоо хэмжээг мэдүүлгийн нэгжээр (кг, литр г.м.) оруулна.", blocking: true },
  value: { title: "Гаалийн үнэ тодорхойгүй", fix: "Үнэ, валютыг оруулна. Мэдүүлэгт гаалийн үнэ заавал бичнэ.", blocking: true },
  weight: { title: "Жин тодорхойгүй", fix: "Баглаа боодлын жагсаалтыг оруулбал цэвэр, бохир жинг мэдүүлэгт бөглөнө.", blocking: true },
  unlisted: { title: "Баглаа боодлын жагсаалтад алга", fix: "Нэхэмжлэхэд байгаа ч жагсаалтад алга. Нийлүүлэгчээс тодруулна.", blocking: true },
  packqty: {
    title: "Тоо хэмжээ зөрсөн",
    fix: "Нэхэмжлэх, жагсаалтын аль нь зөвийг нийлүүлэгчээс тодруулж, баримтаа засуулна.",
    blocking: true,
  },
  netgross: { title: "Цэвэр жин бохир жингээс их", fix: "Жагсаалтын жинг нийлүүлэгчээр засуулна.", blocking: true },
  extra: {
    title: "Нэхэмжлэхэд байхгүй бараа",
    fix: "Жагсаалтад байгаа ч нэхэмжлэхэд алга. Мэдүүлээгүй бараа гаалийн зөрчил болно.",
    blocking: true,
  },
  licence: { title: "Тусгай зөвшөөрөл (лиценз)", fix: "Лицензийн дугаарыг ачаа хил дээр ирэхээс өмнө бэлдэнэ.", blocking: false },
  barcode: { title: "Барааны бар код", fix: "Нийлүүлэгчээс бар кодыг авч мэдүүлэгт бичнэ.", blocking: false },
  lab: { title: "Лабораторийн дүгнэлт", fix: "Гаалийн лабораторид дээж өгөх хугацааг тооцно.", blocking: false },
  excise: { title: "Онцгой албан татвар", fix: "Онцгой албан татварын төлбөрийг урьдчилан тооцно.", blocking: false },
  fuel: { title: "Түлшний албан татвар", fix: "Түлшний албан татварыг урьдчилан тооцно.", blocking: false },
  supplier: { title: "Нийлүүлэгчийн кодтой зөрсөн", fix: "Гаалийн байцаагч асууж магадгүй тул үндэслэлээ бэлдэнэ.", blocking: false },
  consistency: {
    title: "Төстэй бараа өөр кодтой",
    fix: "Нэг төрлийн бараа өөр өөр кодтой байна. Ялгаа нь үндэслэлтэй эсэхийг шалгана.",
    blocking: false,
  },
  certificate: { title: "Гарал үүслийн гэрчилгээ", fix: "Нийлүүлэгчээс гэрчилгээ авбал гаалийн татвар буурна.", blocking: false },
};

/** The weight issue once a packing list is in: the list itself has no weight for these. */
const NO_WEIGHT_ON_LIST = "Жагсаалтад жин бичээгүй байна. Цэвэр, бохир жинг нийлүүлэгчээс авна.";

/** Products whose names say they are the same kind of goods, yet carry different codes. */
export function oddCodes(rows: Row[]): Set<number> {
  const words = rows.map((r) => tokens(r.source));
  const odd = new Set<number>();
  for (let i = 0; i < rows.length; i++)
    for (let j = i + 1; j < rows.length; j++) {
      if (rows[i].code === rows[j].code) continue;
      const shared = [...words[i]].filter((w) => words[j].has(w)).length;
      const d = dice(words[i], words[j]);
      if ((shared >= 3 && d >= 0.6) || (shared >= 2 && d >= 0.8)) odd.add(i).add(j);
    }
  return odd;
}

export type Readiness = {
  ready: number;
  total: number;
  /** Products whose code is settled, its 8-digit code included. */
  codes: number;
  /** Products with everything else the declaration needs: quantity, value, weights, a packing list that agrees. */
  papers: number;
  issues: Issue[];
};

const CODE_KINDS: readonly IssueKind[] = ["code", "nat"];

export function readiness(rows: Row[], costs: RowCost[], packing?: Packing | null): Readiness {
  const by = new Map<IssueKind, Issue>();
  const add = (kind: IssueKind, index: number | null, name: string, saves = 0) => {
    const issue = by.get(kind) ?? { kind, ...TEXT[kind], items: [], ...(kind === "certificate" ? { saves: 0 } : {}) };
    if (kind === "weight" && packing) issue.fix = NO_WEIGHT_ON_LIST;
    issue.items.push({ index, name });
    if (kind === "certificate") issue.saves = (issue.saves ?? 0) + saves;
    by.set(kind, issue);
  };
  const odd = oddCodes(rows);
  let ready = 0;
  let codes = 0;
  let papers = 0;
  rows.forEach((r, i) => {
    const name = r.source;
    const c = costs[i];
    const w = weightsOf(r);
    const blockers: IssueKind[] = [];
    if (r.state !== "ready") blockers.push("code");
    if (!r.nat && natsFor(r.result, r.code).length > 1) blockers.push("nat");
    if (declQuantity(r).needsInput) blockers.push("qty");
    if (!c || c.state === "value") blockers.push("value");
    if (packing && !r.pack) blockers.push("unlisted");
    else if (w?.net == null || w?.gross == null) blockers.push("weight");
    if (qtyDiff(r)) blockers.push("packqty");
    if (netAboveGross(w)) blockers.push("netgross");
    for (const k of blockers) add(k, i, name);
    if (blockers.length === 0) ready++;
    if (!blockers.some((k) => CODE_KINDS.includes(k))) codes++;
    if (blockers.every((k) => CODE_KINDS.includes(k))) papers++;
    for (const f of codeFlags(r.result, r.code, r.nat)) add(f, i, name);
    if (r.supplierHs && r.supplierHs.slice(0, 6) !== r.code) add("supplier", i, name);
    if (odd.has(i)) add("consistency", i, name);
    if (c?.state === "done" && c.cost.deal && !c.cost.deal.applied && c.cost.deal.saves >= 1) add("certificate", i, name, c.cost.deal.saves);
  });
  for (const l of packing?.extra ?? []) add("extra", null, l.name);
  const order: IssueKind[] = [
    "code", "nat", "qty", "value", "weight", "unlisted", "packqty", "netgross", "extra",
    "licence", "lab", "barcode", "excise", "fuel", "supplier", "consistency", "certificate",
  ];
  return { ready, total: rows.length, codes, papers, issues: order.flatMap((k) => (by.has(k) ? [by.get(k)!] : [])) };
}
