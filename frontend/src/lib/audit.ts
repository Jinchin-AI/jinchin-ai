// The action log in words. Shared by the server, which writes it, and the pages that show it.
import { SHIPMENT_LABEL, isShipmentStatus } from "./shipment";

export const AUDIT_LABEL = {
  codes: "Барааны код хадгалсан",
  resolve: "Барааны код шийдсэн",
  escalate: "Код ахлахад шилжүүлсэн",
  return: "Код мэдүүлэгчид буцаасан",
  shipment: "Ачаа бүртгэсэн",
  status: "Ачааны төлөв өөрчилсөн",
  assign: "Мэдүүлэгч хуваарилсан",
  client: "Ачааны харилцагч сонгосон",
  handover: "Ачааг өөр хүнд шилжүүлсэн",
  due: "Ачааны хугацаа өөрчилсөн",
  papers: "Бичиг баримт тэмдэглэсэн",
  customer: "Харилцагчийн мэдээлэл өөрчилсөн",
  customer_add: "Харилцагч бүртгэсэн",
  quote: "Үнийн санал өөрчилсөн",
  user_add: "Хэрэглэгч урьсан",
  user_role: "Хэрэглэгчийн эрх өөрчилсөн",
  user_access: "Нэвтрэх эрх өөрчилсөн",
  user_off: "Нэвтрэх эрх хаасан",
  user_on: "Нэвтрэх эрх нээсэн",
  user_link: "Нэвтрэх холбоос үүсгэсэн",
  user_client: "Харилцагчийг өөр компанид шилжүүлсэн",
  client_add: "Харилцагч компани нэмсэн",
  company: "Компанийн мэдээлэл өөрчилсөн",
} as const;
export type AuditAction = keyof typeof AUDIT_LABEL;

/** What a reader looks for, and the actions that belong to it. */
export const AUDIT_GROUPS = {
  people: { label: "Хэрэглэгч, эрх", actions: ["user_add", "user_role", "user_access", "user_off", "user_on", "user_link", "user_client", "client_add"] },
  codes: { label: "Барааны код", actions: ["codes", "resolve", "escalate", "return"] },
  ships: { label: "Ачаа", actions: ["shipment", "status", "assign", "client", "handover", "due", "papers"] },
  sales: { label: "Харилцагч, үнийн санал", actions: ["customer", "customer_add", "quote"] },
  company: { label: "Компани", actions: ["company"] },
} as const satisfies Record<string, { label: string; actions: readonly AuditAction[] }>;
export type AuditGroup = keyof typeof AUDIT_GROUPS;
export const isAuditGroup = (v: unknown): v is AuditGroup => typeof v === "string" && Object.hasOwn(AUDIT_GROUPS, v);

/** detail: what it was done to. old_value and new_value: what changed; entries from before these were kept have neither. */
export type AuditRow = { id: string; user_id: string; action: AuditAction; detail: string; old_value: string | null; new_value: string | null; ref: string | null; created_at: string };

const word = (action: AuditAction, v: string) => (action === "status" && isShipmentStatus(v) ? SHIPMENT_LABEL[v] : v);

/** One entry as it is read: what was done, to what, and from what to what. */
export function describe(a: AuditRow): { title: string; subject: string; from: string | null; to: string | null } {
  const from = a.old_value === null ? null : word(a.action, a.old_value);
  const to = a.new_value === null ? null : word(a.action, a.new_value);
  // An action this version does not know still says something.
  let title: string = AUDIT_LABEL[a.action] ?? a.action;
  if (a.action === "resolve" && to) title = from ? "Код засаж баталсан" : "Код баталсан";
  return { title, subject: a.detail, from, to };
}
