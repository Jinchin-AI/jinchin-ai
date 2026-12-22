// What a shipment needs next, and from whom. The work table, the shipment list and the shipment page all say it the same way.
import { asksClient, type ShipmentSummary } from "./shipment";

export type Step = {
  label: string;
  /** act: the declarant can do it now. wait: someone else's turn. done: nothing left. */
  turn: "act" | "wait" | "done";
  /** Where it is done, and what the button there says. */
  href: string;
  button: string;
  /** Codes left open in the invoice itself: they are chosen there and saved again. */
  inInvoice?: boolean;
};

type Work = Pick<ShipmentSummary, "id" | "status" | "products" | "checking" | "toCheck" | "withSenior" | "seniorSaid" | "answers" | "unanswered" | "needs">;

/** The first thing to do comes first: news from others, then codes, then the declaration. Waiting comes only when nothing can be done. */
export function nextStep(s: Work): Step {
  const page = { href: `/shipments/${s.id}`, button: "Нээх" };
  const queue = (tab = "") => ({ href: `/queue?ship=${s.id}${tab}`, button: "Шалгах" });
  if (s.seniorSaid > 0) return { label: `Ахлахын хариу ирсэн: ${s.seniorSaid} бараа`, turn: "act", ...queue(s.toCheck > 0 ? "" : "&tab=answered"), button: "Үзэх" };
  if (s.answers > 0) return { label: `Харилцагчийн шинэ хариу: ${s.answers}`, turn: "act", ...page, button: "Үзэх" };
  if (s.unanswered) return { label: "Харилцагчийн мессежид хариулах", turn: "act", ...page, button: "Хариулах" };
  if (s.toCheck > 0) return { label: `${s.toCheck} барааны код шалгах`, turn: "act", ...queue() };
  if (s.status === "released") return { label: "Дууссан", turn: "done", ...page };
  if (s.status === "declared") return { label: "Гаалиас гарахыг хүлээж байна", turn: "wait", ...page };
  if (asksClient(s).length > 0) return { label: "Харилцагчийн хариуг хүлээж байна", turn: "wait", ...page };
  if (s.withSenior > 0) return { label: `Ахлахын шийдвэрийг хүлээж байна: ${s.withSenior} бараа`, turn: "wait", ...page };
  const open = s.checking - s.toCheck - s.withSenior;
  if (open > 0) return { label: `${open} барааны код шийдэгдээгүй`, turn: "act", ...page, inInvoice: true };
  return { label: "Мэдүүлэг бүрдүүлэх", turn: "act", ...page };
}

const TURN = { act: 0, wait: 1, done: 2 };

/** What can be done now first; among equals the nearest deadline, then what has waited longest. */
export const byWork = (a: ShipmentSummary, b: ShipmentSummary) =>
  TURN[nextStep(a).turn] - TURN[nextStep(b).turn] || (a.due ?? "9999").localeCompare(b.due ?? "9999") || Date.parse(a.updatedAt) - Date.parse(b.updatedAt);
