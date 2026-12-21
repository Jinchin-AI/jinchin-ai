// Roles inside a company and what each may do. Shared by the menu, the proxy and the server checks.

export const ROLES = ["admin", "senior", "broker", "sales", "client"] as const;
export type Role = (typeof ROLES)[number];

export type Permission = "classify" | "approve" | "review" | "history" | "users";

export const ROLE_INFO: Record<Role, { label: string; about: string; can: readonly Permission[] }> = {
  admin: {
    label: "Админ",
    about: "Хэрэглэгч нэмж, эрх олгоно. Бүх хэсгийг харна.",
    can: ["classify", "approve", "review", "history", "users"],
  },
  senior: {
    label: "Ахлах мэргэжилтэн",
    about: "Хянуулсан барааны кодыг шийдэж, батална.",
    can: ["classify", "approve", "review", "history"],
  },
  broker: {
    label: "Гаалийн мэдүүлэгч",
    about: "Нэхэмжлэхийн кодыг олж, батлан, мэдүүлэг бэлдэнэ.",
    can: ["classify", "approve", "history"],
  },
  sales: {
    label: "Борлуулалт",
    about: "Харилцагчид татвар, шаардлагын урьдчилсан тооцоо гаргана.",
    can: ["classify", "history"],
  },
  client: {
    label: "Харилцагч",
    about: "Өөрийн нэхэмжлэхийг илгээж, үр дүнгээ харна.",
    can: ["classify"],
  },
};

export const isRole = (v: unknown): v is Role => typeof v === "string" && (ROLES as readonly string[]).includes(v);

export const can = (role: Role, p: Permission): boolean => ROLE_INFO[role].can.includes(p);

/** Pages that need more than being signed in. Everything else is open to every role. */
export const PAGE_PERMISSION: Record<string, Permission> = {
  "/queue": "review",
  "/history": "history",
  "/users": "users",
};

export function canOpen(role: Role, pathname: string): boolean {
  const p = PAGE_PERMISSION[pathname];
  return !p || can(role, p);
}
