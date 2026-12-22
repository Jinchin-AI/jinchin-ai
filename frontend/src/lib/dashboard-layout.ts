// What each role finds on its dashboard, in order. One set of panels; a role is only a choice of them.
import { can, type Permission, type Role } from "./roles";

/** Each panel, and the permission without which it is never shown or loaded. */
export const PANELS = {
  usage: "users",
  workload: "users",
  attention: "company",
  log: "company",
  reviews: "review",
  disagreements: "review",
  corrections: "review",
  work: "review",
  supplier: "approve",
  tools: "quote",
  tasks: "customers",
  tracking: "track",
  needs: "classify",
  drafts: "classify",
  active: "classify",
  costs: "classify",
  contact: "classify",
} as const satisfies Record<string, Permission>;
export type PanelId = keyof typeof PANELS;

/** What the server has to read for the panels. */
export type Source = "ships" | "queue" | "facts" | "users" | "log" | "quotes" | "company";

type Layout = { title: string; actions: { href: string; label: string }[]; panels: PanelId[]; sources: Source[] };

export const DASHBOARD: Record<Role, Layout> = {
  admin: {
    title: "Компанийн самбар",
    actions: [{ href: "/users?invite=1", label: "Хүн урих" }],
    // First what someone has to act on, then how the work goes.
    panels: ["attention", "workload", "log", "usage"],
    sources: ["ships", "queue", "facts", "users", "log", "company"],
  },
  senior: {
    title: "Хяналтын самбар",
    actions: [{ href: "/queue", label: "Хянаж эхлэх" }],
    panels: ["reviews", "corrections", "disagreements"],
    sources: ["queue", "facts", "users"],
  },
  broker: {
    title: "Миний ажил",
    actions: [
      { href: "/invoice", label: "Нэхэмжлэх оруулах" },
      { href: "/queue", label: "Ирсэн бараа" },
    ],
    panels: ["work", "supplier", "tools"],
    sources: ["ships", "queue"],
  },
  sales: {
    title: "Миний ажил",
    actions: [
      { href: "/quotes/new", label: "Үнийн санал гаргах" },
      { href: "/customers?new=1", label: "Харилцагч бүртгэх" },
    ],
    panels: ["tasks"],
    sources: ["ships", "users", "quotes"],
  },
  client: {
    title: "Миний ачаа",
    actions: [{ href: "/invoice", label: "Нэхэмжлэх оруулах" }],
    // First what waits for them, then what they have not sent, then what is under way; figures and contact last.
    panels: ["needs", "drafts", "active", "contact", "costs"],
    sources: ["ships"],
  },
};

/** The panels of a role; one it has no permission for is left out even if listed by mistake. */
export const panelsFor = (role: Role): PanelId[] => DASHBOARD[role].panels.filter((p) => can(role, PANELS[p]));
