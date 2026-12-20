// A message to the supplier with every question the AI could not settle from the invoice.
import type { OpenQuestion, SupplierLang } from "./api";
import { narrowNats } from "./details";
import { natsFor, needsNat, type Row } from "./rows";

export type Asked = OpenQuestion & { line: number };
/** The message as it was copied, so a reply that says "2." can be matched to its question. */
export type Sent = { list: Asked[]; questions: string[]; lang: SupplierLang };

/** What only the supplier can say about a row: the AI's question, or what decides between its 8-digit codes. */
export function factOf(row: Row): OpenQuestion | null {
  if (row.state === "ready") return null;
  const question = row.edited ? "" : row.result.clarifying_question?.trim();
  if (question) return { product: row.source, question, answers: row.result.quick_replies ?? [] };
  if (!needsNat(row)) return null;
  const { fits, missing } = narrowNats(row.result.description, natsFor(row.result, row.code));
  if (fits.length < 2) return null;
  const answers = fits.map((n) => n.mn).filter((mn) => !/^бусад$/i.test(mn.trim())).slice(0, 5);
  return { product: row.source, question: missing.length ? `Энэ барааны дараах мэдээллийг бичнэ үү: ${missing.join(", ")}.` : "Энэ бараа дараах төрлүүдийн аль нь вэ?", answers };
}

/** Questions for the supplier: the ones the clerk left for them, or every open one when none was left. */
export function openQuestions(rows: Row[]): Asked[] {
  const all = rows.flatMap((r, i) => {
    const fact = factOf(r);
    return fact && (r.asked || (!r.edited && r.result.clarifying_question?.trim())) ? [{ line: i + 1, ...fact, asked: !!r.asked }] : [];
  });
  const left = all.filter((a) => a.asked);
  return (left.length ? left : all).map(({ line, product, question, answers }) => ({ line, product, question, answers }));
}

const TEXT: Record<SupplierLang, { hello: string; intro: string; line: (n: number) => string; end: string }> = {
  en: {
    hello: "Hello,",
    intro: "We are preparing the customs declaration for your shipment to Mongolia. To declare the goods correctly, please confirm the following:",
    line: (n) => `Line ${n}`,
    end: "Photos or a data sheet are also welcome. Thank you.",
  },
  zh: {
    hello: "您好，",
    intro: "我们正在为贵公司发往蒙古国的货物办理报关。为准确申报，请确认以下信息：",
    line: (n) => `第${n}行`,
    end: "如有产品照片或规格书，也请一并提供。谢谢！",
  },
};

/** `questions` are in the supplier's language and in the order of `list`. */
export function letter(list: Asked[], questions: string[], lang: SupplierLang): string {
  const t = TEXT[lang];
  const body = list.map((a, i) => `${i + 1}. ${t.line(a.line)}: ${a.product}\n   ${questions[i]}`);
  return [t.hello, t.intro, ...body, t.end].join("\n\n");
}
