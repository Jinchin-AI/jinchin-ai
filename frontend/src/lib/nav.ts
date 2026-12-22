// The menu of each role, its own work first.
import { canOpen, queueLabel, type Role, type Who } from "./roles";

const PAGES = {
  "/dashboard": { label: "Самбар" },
  "/invoice": { label: "Нэхэмжлэх оруулах" },
  "/shipments": { label: "Ачаа" },
  "/queue": { label: "Хянах бараа" },
  "/lookup": { label: "Нэг бараа" },
  "/quotes": { label: "Үнийн санал" },
  "/customers": { label: "Харилцагчид" },
  "/history": { label: "Түүх" },
  "/users": { label: "Хэрэглэгчид" },
  "/overview": { label: "Компанийн самбар" },
  "/audit": { label: "Үйлдлийн бүртгэл" },
  "/company": { label: "Компани" },
  "/account": { label: "Тохиргоо" },
} as const;
type Href = keyof typeof PAGES;

const ORDER: Record<Role, readonly Href[]> = {
  admin: ["/dashboard", "/users", "/shipments", "/queue", "/history", "/audit", "/company", "/account"],
  senior: ["/queue", "/dashboard", "/history", "/shipments", "/lookup", "/invoice", "/quotes", "/account"],
  broker: ["/dashboard", "/invoice", "/queue", "/shipments", "/lookup", "/history", "/quotes", "/account"],
  sales: ["/dashboard", "/shipments", "/customers", "/quotes", "/invoice", "/lookup", "/history", "/account"],
  client: ["/dashboard", "/invoice", "/shipments", "/lookup", "/history", "/account"],
};

export type NavItem = { href: Href; label: string };

/** Added to the menu of someone who does professional work and runs the company too, before their own settings. */
const ADMIN: readonly Href[] = ["/overview", "/users", "/audit", "/company"];

const hrefs = ({ role, admin }: Who) => (admin && role !== "admin" ? [...ORDER[role].slice(0, -1), ...ADMIN, ...ORDER[role].slice(-1)] : ORDER[role]);

export const navFor = ({ role, admin }: Who): NavItem[] =>
  hrefs({ role, admin }).filter((href) => canOpen({ role, admin }, href)).map((href) => ({ href, label: href === "/queue" ? queueLabel(role) : PAGES[href].label }));

export const isActive = (pathname: string, href: string) => pathname === href || pathname.startsWith(`${href}/`);
