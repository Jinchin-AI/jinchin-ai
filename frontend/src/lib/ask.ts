// What to ask the clerk about a row that is not ready: one question at a time, the one that matters first.
import type { NatCode } from "./api";
import { narrowNats } from "./details";
import { FLAG_LABEL } from "./border";
import { borderRival, checkReason, choices, natsFor, needsNat, type Choice, type Row } from "./rows";

export type Ask = { title: string; /** Why it is asked, when the title does not say it. */ why?: string } & (
  | { kind: "fact"; options: string[] }
  | { kind: "nat"; options: NatCode[]; rest: NatCode[] }
  | { kind: "code"; options: Choice[] }
  | { kind: "confirm" }
  | { kind: "pick" }
);

export function askOf(row: Row): Ask | null {
  if (row.state !== "check") return null;
  const why = checkReason(row);
  const question = row.edited ? "" : row.result.clarifying_question?.trim();
  const options = choices(row);
  // An earlier approval with another code comes before the AI's own question.
  const conflict = !row.memory?.similar && options.some((c) => c.code === row.memory?.code && c.code !== row.code);
  if (question && !conflict) return { kind: "fact", title: question, options: row.result.quick_replies ?? [] };
  const nats = natsFor(row.result, row.code);
  if (options.length > 1) {
    const rival = conflict ? null : borderRival(row.result, row.code, row.nat);
    const plain = rival ? `Аль кодыг сонгохоос хамаарч дараах нь өөрчлөгдөнө: ${rival.flags.map((f) => FLAG_LABEL[f].toLowerCase()).join(", ")}.` : why;
    return { kind: "code", title: "Энэ бараанд аль нь тохирох вэ?", why: plain, options };
  }
  if (needsNat(row)) {
    if (nats.length === 0) return { kind: "pick", title: "Өөр код сонгоно уу", why };
    const fits = narrowNats(row.result.description, nats).fits;
    return { kind: "nat", title: "Энэ бараанд аль нь тохирох вэ?", why, options: fits, rest: nats.filter((n) => !fits.includes(n)) };
  }
  return { kind: "confirm", title: "Энэ код зөв үү?", why };
}

/** Rows waiting for the clerk, in invoice order. Rows left for the supplier are not among them. */
export function askQueue(rows: Row[]): number[] {
  return rows.flatMap((r, i) => (r.state === "check" && !r.asked ? [i] : []));
}

/** The next row to ask about after `from`, going round to the start. */
export function nextAsk(rows: Row[], from: number): number | null {
  const queue = askQueue(rows);
  return queue.find((i) => i > from) ?? queue[0] ?? null;
}

/** Where every product stands. */
export function tally(rows: Row[]) {
  const n = (is: (r: Row) => boolean) => rows.filter(is).length;
  return {
    ready: n((r) => r.state === "ready"),
    mine: askQueue(rows).length,
    supplier: n((r) => r.state === "check" && !!r.asked),
    senior: n((r) => r.state === "senior"),
  };
}
