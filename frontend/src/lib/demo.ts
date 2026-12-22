// The demo company: one person per role. `npm run seed:demo` creates it; with JINCHIN_DEMO_LOGIN=1 the
// login page opens it in one click.
import type { Role } from "./roles";

export const DEMO_COMPANY = "Туршилтын ложистик ХХК";

export const DEMO_PEOPLE: readonly { role: Role; name: string; email: string }[] = [
  { role: "admin", name: "Админ Туршилт", email: "admin@demo.test" },
  { role: "senior", name: "Ахлах Туршилт", email: "senior@demo.test" },
  { role: "broker", name: "Мэдүүлэгч Туршилт", email: "broker@demo.test" },
  { role: "sales", name: "Борлуулалт Туршилт", email: "sales@demo.test" },
  { role: "client", name: "Харилцагч Туршилт", email: "client@demo.test" },
];

/** Roles the login page offers in one click, in the order work flows. Never the admin: anyone can press
 *  these, and an admin could lock the others out. */
export const DEMO_ROLES: readonly Role[] = ["client", "broker", "senior", "sales"];

export const DEMO_TASK: Partial<Record<Role, string>> = {
  client: "Нэхэмжлэхээ илгээнэ",
  broker: "Код шалгаж, мэдүүлэг бэлдэнэ",
  senior: "Хянуулсан барааг батална",
  sales: "Үнийн санал гаргана",
};

export function demoEmail(role: Role): string | null {
  return DEMO_ROLES.includes(role) ? (DEMO_PEOPLE.find((p) => p.role === role)?.email ?? null) : null;
}
