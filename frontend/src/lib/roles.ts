// Roles inside a company and what each may do. Shared by the menu, the proxy and the server checks.

export const ROLES = ["admin", "senior", "broker", "sales", "client"] as const;
export type Role = (typeof ROLES)[number];

export type Permission = "classify" | "approve" | "review" | "history" | "quote" | "users";

export const ROLE_INFO: Record<Role, { label: string; about: string; can: readonly Permission[] }> = {
  admin: {
    label: "Админ",
    about: "Хэрэглэгч нэмж, эрх олгоно. Бүх хэсгийг харна.",
    can: ["classify", "approve", "review", "history", "quote", "users"],
  },
  senior: {
    label: "Ахлах мэргэжилтэн",
    about: "Хянуулсан барааны кодыг шийдэж, батална.",
    can: ["classify", "approve", "review", "history", "quote"],
  },
  broker: {
    label: "Гаалийн мэдүүлэгч",
    about: "Нэхэмжлэхийн кодыг олж, батлан, мэдүүлэг бэлдэнэ. Харилцагчийн илгээсэн барааг шалгана.",
    can: ["classify", "approve", "review", "history", "quote"],
  },
  sales: {
    label: "Борлуулалт",
    about: "Харилцагчид татвар, шаардлагын урьдчилсан тооцоо гаргана.",
    can: ["classify", "history", "quote"],
  },
  client: {
    label: "Харилцагч",
    about: "Өөрийн нэхэмжлэхийг илгээж, үр дүнгээ харна.",
    can: ["classify", "history"],
  },
};

/**
 * Who settles a code sent for checking. A declarant checks what clients and sales sent;
 * what a declarant sends goes up to a senior (or the admin).
 */
export function canResolve(role: Role, submittedBy: Role): boolean {
  if (role === "admin" || role === "senior") return true;
  return role === "broker" && (submittedBy === "client" || submittedBy === "sales");
}

/** Who is expected to check a row sent by this role. */
export const checkerOf = (submittedBy: Role): string =>
  submittedBy === "client" || submittedBy === "sales" ? "Мэдүүлэгч шалгана" : "Ахлах хянана";

export const isRole = (v: unknown): v is Role => typeof v === "string" && (ROLES as readonly string[]).includes(v);

export const can = (role: Role, p: Permission): boolean => ROLE_INFO[role].can.includes(p);

/**
 * Where a product goes when this role cannot settle it, as its button reads. Clients and sales hand it to a
 * declarant, a declarant to a senior; a senior or the admin settles it, so they get no such button.
 */
export function escalation(role: Role): { label: string; undo: string; /** On the question screen. */ ask: string; hint?: string } | null {
  if (role === "admin" || role === "senior") return null;
  return role === "broker"
    ? { label: "Ахлахаар хянуулах", undo: "Хянуулахаа болих", ask: "Ахлахаар хянуулах" }
    : // A client or sales may not know the detail: the declarant decides.
      { label: "Мэдүүлэгчээр шалгуулах", undo: "Шалгуулахаа болих", ask: "Мэдэхгүй байна", hint: "Мэдүүлэгч шийднэ" };
}

/** Pages that need more than being signed in. Everything else is open to every role. */
export const PAGE_PERMISSION: Record<string, Permission> = {
  "/queue": "review",
  "/history": "history",
  "/quote": "quote",
  "/users": "users",
};

export function canOpen(role: Role, pathname: string): boolean {
  const p = PAGE_PERMISSION[pathname];
  return !p || can(role, p);
}

/** Where each role starts: the work that is theirs first. Each is a page the role may open. */
export const HOME: Record<Role, string> = { admin: "/invoice", senior: "/queue", broker: "/queue", sales: "/quote", client: "/invoice" };

/** The review page is a declarant's inbox (what clients sent) and a senior's review (what declarants sent). */
export const queueLabel = (role: Role) => (role === "broker" ? { label: "Ирсэн", short: "Ирсэн" } : { label: "Хянах бараа", short: "Хянах" });
