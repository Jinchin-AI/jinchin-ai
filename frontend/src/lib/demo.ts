// The demo company: one person per role. `npm run seed:demo` creates it; with JINCHIN_DEMO_LOGIN=1 the
// /demo page opens it in one click.
import type { Role } from "./roles";

export const DEMO_COMPANY = "Туршилтын ложистик ХХК";

/** The client companies the demo brokerage serves: one workspace each. Made-up names. */
export const DEMO_CLIENTS = ["Импортлогч А ХХК", "Импортлогч Б ХХК"] as const;

/** `client`: the client company a client user belongs to. */
export const DEMO_PEOPLE: readonly { role: Role; name: string; email: string; client?: (typeof DEMO_CLIENTS)[number] }[] = [
  { role: "admin", name: "Админ Туршилт", email: "admin@demo.test" },
  { role: "senior", name: "Ахлах Туршилт", email: "senior@demo.test" },
  { role: "broker", name: "Мэдүүлэгч Туршилт", email: "broker@demo.test" },
  { role: "sales", name: "Зохицуулагч Туршилт", email: "sales@demo.test" },
  { role: "client", name: "Харилцагч Туршилт", email: "client@demo.test", client: "Импортлогч А ХХК" },
  { role: "client", name: "Харилцагч Б Туршилт", email: "client.b@demo.test", client: "Импортлогч Б ХХК" },
];

/** Roles the /demo page offers in one click, in the order work flows. Never the admin: anyone can press
 *  these, and an admin could lock the others out. */
export const DEMO_ROLES: readonly Role[] = ["client", "broker", "senior", "sales"];

/** With `admin` the admin too: only for `npm run dev` on one's own computer (see demoLogin). */
export const demoRoles = (admin = false): readonly Role[] => (admin ? [...DEMO_ROLES, "admin"] : DEMO_ROLES);

export const DEMO_TASK: Record<Role, string> = {
  client: "Нэхэмжлэх илгээх, үр дүн харах",
  broker: "Бараа ангилах, мэдүүлэг бэлтгэх",
  senior: "Ангиллыг хянаж баталгаажуулах",
  sales: "Ачаа болон харилцагчийг зохицуулах",
  admin: "Байгууллага, хэрэглэгчийг удирдах",
};

/** The account behind a role's button: the first person with that role. */
export function demoEmail(role: Role, admin = false): string | null {
  return demoRoles(admin).includes(role) ? (DEMO_PEOPLE.find((p) => p.role === role)?.email ?? null) : null;
}
