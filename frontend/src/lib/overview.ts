// The company at a glance for an administrator: six figures that say what they are measured against, and what needs
// someone to act. Pure, so each can be tested.
import { profileGaps, type Company } from "./company";
import { dueState } from "./due";
import { can, type Role } from "./roles";
import type { ShipmentSummary } from "./shipment";
import { agreement, type Fact } from "./stats";

const DAY = 86_400_000;
export type OverviewPerson = { id: string; name: string; role: Role; admin: boolean; active: boolean; joined: boolean; createdAt: string };
type Waiting = { holder: "broker" | "senior"; since: string };
export type Overview = { now: number; ships: ShipmentSummary[]; queue: Waiting[]; facts: Fact[]; users: OverviewPerson[] };
export type Figure = { label: string; value: string; note: string; href?: string; warn?: boolean };

const open = (ships: ShipmentSummary[]) => ships.filter((s) => s.status !== "released");
const settledAt = (f: Fact) => (f.status === "review" ? null : Date.parse(f.resolved_at ?? f.created_at));

/** "40 мин", "5 цаг", "3 өдөр" */
export function span(ms: number): string {
  const min = Math.max(1, Math.round(ms / 60_000));
  return min < 60 ? `${min} мин` : min < 48 * 60 ? `${Math.round(min / 60)} цаг` : `${Math.round(min / 1440)} өдөр`;
}

/** How long checking took for half of the codes that were checked; null when none were. */
export function reviewTime(facts: Fact[]): { median: number; n: number } | null {
  const took = facts.flatMap((f) => (f.status === "resolved" && f.resolved_at ? [Date.parse(f.resolved_at) - Date.parse(f.created_at)] : [])).sort((a, b) => a - b);
  if (took.length === 0) return null;
  const mid = took.length >> 1;
  return { median: took.length % 2 ? took[mid] : (took[mid - 1] + took[mid]) / 2, n: took.length };
}

/** With fewer than this a percentage would say more than is known. */
const ENOUGH = 20;

export function figures({ now, ships, queue, facts, users }: Overview): Figure[] {
  const live = open(ships);
  const late = live.filter((s) => dueState(s, now) === "late").length;
  const oldest = Math.max(0, ...queue.map((x) => now - Date.parse(x.since)));
  const done = (from: number, to: number) => facts.filter((f) => { const t = settledAt(f); return t !== null && t > now - from * DAY && t <= now - to * DAY; }).length;
  const time = reviewTime(facts);
  const a = agreement(facts);
  const staff = users.filter((u) => u.role !== "client" && u.active);
  const pending = staff.filter((u) => !u.joined).length;
  return [
    { label: "Нээлттэй ачаа", value: String(live.length), note: late > 0 ? `${late} хугацаа хэтэрсэн` : "Хугацаа хэтэрсэн ачаа алга", href: late > 0 ? "/shipments?need=late" : "/shipments", warn: late > 0 },
    { label: "Шийдвэр хүлээж буй код", value: String(queue.length), note: queue.length > 0 ? `Хамгийн удаан нь ${span(oldest)} хүлээсэн` : "Хүлээж буй код алга", href: "/queue", warn: oldest > DAY },
    { label: "7 хоногт шийдсэн код", value: String(done(7, 0)), note: `Өмнөх 7 хоногт ${done(14, 7)}`, href: "/history" },
    { label: "Код хянах хугацаа", value: time ? span(time.median) : "–", note: time ? `30 хоногт хянасан ${time.n} кодын голч` : "30 хоногт хянасан код алга" },
    { label: "AI-ийн код хэвээр үлдсэн", value: a.share === null ? "–" : a.settled < ENOUGH ? `${a.kept} / ${a.settled}` : `${Math.round(a.share * 100)}%`, note: a.settled > 0 ? `30 хоногт шийдсэн ${a.settled} код, эхний 6 оронгоор. Нарийвчлал биш.` : "30 хоногт шийдсэн код алга" },
    { label: "Идэвхтэй ажилтан", value: String(staff.length), note: pending > 0 ? `${pending} урилгаа хүлээж аваагүй` : "Бүгд бүртгэлээ идэвхжүүлсэн", href: "/users" },
  ];
}

export type Alert = { id: string; text: string; why: string; href: string; button: string };

/** What an administrator should do something about, the most pressing first. */
export function alerts({ now, ships, queue, users }: Overview, company: Company): Alert[] {
  const out: Alert[] = [];
  const live = open(ships);
  const people = new Map(users.map((u) => [u.id, u]));
  const able = users.filter((u) => u.active && u.role !== "client");
  const late = live.filter((s) => dueState(s, now) === "late").length;
  if (late > 0) out.push({ id: "late", text: `${late} ачааны хугацаа хэтэрсэн`, why: "Хариуцсан мэдүүлэгчээс нь лавлана уу.", href: "/shipments?need=late", button: "Харах" });
  const stuck = live.filter((s) => { const u = s.assignedTo && people.get(s.assignedTo); return u && (!u.active || !can(u, "approve")); });
  if (stuck.length > 0) out.push({ id: "stuck", text: `${stuck.length} ачаа ажиллах боломжгүй хүний нэр дээр байна`, why: "Эрх нь хаагдсан эсвэл өөрчлөгдсөн. Зохицуулагч, ахлах өөр мэдүүлэгч сонгоно.", href: "/shipments", button: "Харах" });
  const slow = queue.filter((x) => now - Date.parse(x.since) > DAY).length;
  if (slow > 0) out.push({ id: "slow", text: `${slow} код нэг өдрөөс удаан хүлээж байна`, why: "Мэдүүлэгч эсвэл ахлахын шийдвэр хүлээж байна.", href: "/queue", button: "Харах" });
  const free = live.filter((s) => !s.assignedTo).length;
  if (free > 0) out.push({ id: "free", text: `${free} ачаанд мэдүүлэгч алга`, why: "Зохицуулагч, ахлах хуваарилна, эсвэл мэдүүлэгч өөрөө авна.", href: "/shipments?who=free", button: "Харах" });
  if (!able.some((u) => u.role === "broker" || u.role === "senior")) out.push({ id: "nobody", text: "Код батлах хүн алга", why: "Мэдүүлэгч эсвэл ахлах мэргэжилтэн урина уу. Өөрөө хийх бол өөртөө мэргэжлийн эрх нэмнэ.", href: "/users?invite=1", button: "Хүн урих" });
  else if (!able.some((u) => u.role === "senior")) out.push({ id: "senior", text: "Ахлах мэргэжилтэн алга", why: "Мэдүүлэгчийн шилжүүлсэн кодыг шийдэх хүн байхгүй.", href: "/users?invite=1", button: "Хүн урих" });
  const unused = users.filter((u) => u.active && !u.joined && now - Date.parse(u.createdAt) > 7 * DAY).length;
  if (unused > 0) out.push({ id: "invites", text: `${unused} урилгын хугацаа дууссан`, why: "Холбоос 7 хоног хүчинтэй. Шинэ холбоос үүсгэж илгээнэ үү.", href: "/users?state=invited", button: "Харах" });
  if (able.filter((u) => u.admin).length === 1) out.push({ id: "admin", text: "Ганц админтай байна", why: "Нууц үгээ мартвал хэн ч нээж өгөхгүй. Өөр нэг хүнд админ эрх нэмэхийг зөвлөе.", href: "/users", button: "Хэрэглэгчид" });
  const gaps = profileGaps(company);
  if (gaps.length > 0) out.push({ id: "profile", text: `Компанийн мэдээлэл дутуу: ${gaps.join(", ")}`, why: "Үнийн санал дээр хэвлэгдэнэ.", href: "/company", button: "Бөглөх" });
  return out;
}
