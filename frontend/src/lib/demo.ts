// The demo company: one person per role. `npm run seed:demo` creates it; with JINCHIN_DEMO_LOGIN=1 the
// /demo page opens it in one click.
import type { Role } from "./roles";

export const DEMO_COMPANY = "Туршилтын ложистик ХХК";

export const DEMO_PEOPLE: readonly { role: Role; name: string; email: string }[] = [
  { role: "admin", name: "Админ Туршилт", email: "admin@demo.test" },
  { role: "senior", name: "Ахлах Туршилт", email: "senior@demo.test" },
  { role: "broker", name: "Мэдүүлэгч Туршилт", email: "broker@demo.test" },
  { role: "sales", name: "Зохицуулагч Туршилт", email: "sales@demo.test" },
  { role: "client", name: "Харилцагч Туршилт", email: "client@demo.test" },
];

/** Roles the /demo page offers in one click, in the order work flows. */
export const DEMO_ROLES: readonly Role[] = ["client", "broker", "senior", "sales", "admin"];

/** Anyone can open the demo admin, who could lock the others out: on a public site they look at everything and change
 *  no person and no company setting. On one's own computer (`npm run dev`) they can. */
export const demoLocked = (email: string, env: { JINCHIN_DEMO_LOGIN?: string; NODE_ENV?: string } = process.env): boolean =>
  env.JINCHIN_DEMO_LOGIN === "1" && env.NODE_ENV !== "development" && DEMO_PEOPLE.some((p) => p.email === email);

export const DEMO_LOCKED = "Туршилтын орчинд хэрэглэгч, компанийн тохиргоог өөрчлөх боломжгүй.";

export const DEMO_TASK: Record<Role, string> = {
  client: "Нэхэмжлэх илгээх, үр дүн харах",
  broker: "Бараа ангилах, мэдүүлэг бэлтгэх",
  senior: "Ангиллыг хянаж баталгаажуулах",
  sales: "Ачаа болон харилцагчийг зохицуулах",
  admin: "Байгууллага, хэрэглэгчийг удирдах",
};

export const demoEmail = (role: Role): string | null => DEMO_PEOPLE.find((p) => p.role === role)?.email ?? null;
