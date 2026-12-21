// Can this shipment cross the border? What stops each product, and what papers to prepare.
import type { RowCost } from "./cost";
import { codeFlags, declQuantity, natsFor, type Row } from "./rows";
import type { Flag } from "./border";

export type IssueKind = "code" | "nat" | "qty" | "value" | Flag | "supplier" | "certificate";

export type Issue = {
  kind: IssueKind;
  title: string;
  /** What to do about it. */
  fix: string;
  /** The product cannot be declared until this is solved. */
  blocking: boolean;
  items: { index: number; name: string }[];
  /** MNT a certificate of origin would save, for "certificate". */
  saves?: number;
};

const TEXT: Record<IssueKind, { title: string; fix: string; blocking: boolean }> = {
  code: { title: "Код батлагдаагүй", fix: "Асуултад хариулж эсвэл кодыг шалгаж батална.", blocking: true },
  nat: { title: "8 оронтой код сонгоогүй", fix: "Мэдүүлэгт бичих 8 оронтой кодыг сонгоно.", blocking: true },
  qty: { title: "Мэдүүлгийн нэгжээр тоо алга", fix: "Тоо хэмжээг мэдүүлгийн нэгжээр (кг, литр г.м.) оруулна.", blocking: true },
  value: { title: "Гаалийн үнэ тодорхойгүй", fix: "Үнэ, валютыг оруулна. Мэдүүлэгт гаалийн үнэ заавал бичнэ.", blocking: true },
  licence: { title: "Тусгай зөвшөөрөл (лиценз)", fix: "Лицензийн дугаарыг ачаа хил дээр ирэхээс өмнө бэлдэнэ.", blocking: false },
  barcode: { title: "Барааны бар код", fix: "Нийлүүлэгчээс бар кодыг авч мэдүүлэгт бичнэ.", blocking: false },
  lab: { title: "Лабораторийн дүгнэлт", fix: "Гаалийн лабораторид дээж өгөх хугацааг тооцно.", blocking: false },
  excise: { title: "Онцгой албан татвар", fix: "Онцгой албан татварын төлбөрийг урьдчилан тооцно.", blocking: false },
  fuel: { title: "Түлшний албан татвар", fix: "Түлшний албан татварыг урьдчилан тооцно.", blocking: false },
  supplier: { title: "Нийлүүлэгчийн кодтой зөрсөн", fix: "Гаалийн байцаагч асууж магадгүй тул үндэслэлээ бэлдэнэ.", blocking: false },
  certificate: { title: "Гарал үүслийн гэрчилгээ", fix: "Нийлүүлэгчээс гэрчилгээ авбал гаалийн татвар буурна.", blocking: false },
};

export type Readiness = { ready: number; total: number; issues: Issue[] };

export function readiness(rows: Row[], costs: RowCost[]): Readiness {
  const by = new Map<IssueKind, Issue>();
  const add = (kind: IssueKind, index: number, name: string, saves = 0) => {
    const issue = by.get(kind) ?? { kind, ...TEXT[kind], items: [], ...(kind === "certificate" ? { saves: 0 } : {}) };
    issue.items.push({ index, name });
    if (kind === "certificate") issue.saves = (issue.saves ?? 0) + saves;
    by.set(kind, issue);
  };
  let ready = 0;
  rows.forEach((r, i) => {
    const name = r.source;
    const c = costs[i];
    const blockers: IssueKind[] = [];
    if (r.state !== "ready") blockers.push("code");
    if (!r.nat && natsFor(r.result, r.code).length > 1) blockers.push("nat");
    if (declQuantity(r).needsInput) blockers.push("qty");
    if (!c || c.state === "value") blockers.push("value");
    for (const k of blockers) add(k, i, name);
    if (blockers.length === 0) ready++;
    for (const f of codeFlags(r.result, r.code, r.nat)) add(f, i, name);
    if (r.supplierHs && r.supplierHs.slice(0, 6) !== r.code) add("supplier", i, name);
    if (c?.state === "done" && c.cost.deal && !c.cost.deal.applied && c.cost.deal.saves >= 1) add("certificate", i, name, c.cost.deal.saves);
  });
  const order: IssueKind[] = ["code", "nat", "qty", "value", "licence", "lab", "barcode", "excise", "fuel", "supplier", "certificate"];
  return { ready, total: rows.length, issues: order.flatMap((k) => (by.has(k) ? [by.get(k)!] : [])) };
}
