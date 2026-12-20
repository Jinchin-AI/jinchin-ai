// A message to the supplier with every question the AI could not settle from the invoice.
import type { OpenQuestion, SupplierLang } from "./api";
import type { Row } from "./rows";

export type Asked = OpenQuestion & { line: number };

/** Lines still waiting for a fact about the product. Lines where the clerk only has to pick a code are left out. */
export function openQuestions(rows: Row[]): Asked[] {
  return rows.flatMap((r, i) => {
    const question = r.result.clarifying_question?.trim();
    if (r.state === "ready" || r.edited || !question) return [];
    return [{ line: i + 1, product: r.source, question, answers: r.result.quick_replies ?? [] }];
  });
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
