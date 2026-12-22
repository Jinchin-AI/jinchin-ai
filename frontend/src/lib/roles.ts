// Roles inside a company and what each may do. Shared by the menu, the proxy and the server checks.

export const ROLES = ["admin", "senior", "broker", "sales", "client"] as const;
export type Role = (typeof ROLES)[number];

/** What a person does for the company's goods. An administrator may have one of these too, or none. */
export const WORK_ROLES = ["senior", "broker", "sales"] as const;
export type WorkRole = (typeof WORK_ROLES)[number];
export const isWorkRole = (v: unknown): v is WorkRole => (WORK_ROLES as readonly unknown[]).includes(v);

/**
 * Running the company and working on its goods are two separate rights. `admin` opens people, settings and the action log;
 * `role` is the professional work. Role "admin" is an administrator with no professional work: they see how it goes and settle nothing.
 */
export type Who = { role: Role; admin?: boolean };

/**
 * queue: read the codes being checked. review: settle them. track: move a shipment along and ask for papers. assign: choose its declarant and its customer.
 * customers: register the company's clients and see them, and work on anyone's quotes. quote: make quotes and read the company's. company: company settings, the overview and the action log.
 */
export type Permission = "classify" | "approve" | "queue" | "review" | "history" | "quote" | "users" | "track" | "assign" | "customers" | "company";

export const ROLE_INFO: Record<Role, { label: string; about: string; can: readonly Permission[] }> = {
  admin: {
    label: "Админ",
    about: "Хэрэглэгч, эрх, компанийн тохиргоог удирдана. Ачаа, кодын явцыг харна, өөрөө шийдэхгүй.",
    can: ["users", "company", "queue", "history"],
  },
  senior: {
    label: "Ахлах мэргэжилтэн",
    about: "Хянуулсан барааны кодыг шийдэж, батална.",
    can: ["classify", "approve", "queue", "review", "history", "quote", "track", "assign"],
  },
  broker: {
    label: "Гаалийн мэдүүлэгч",
    about: "Нэхэмжлэхийн кодыг олж, батлан, мэдүүлэг бэлдэнэ. Харилцагчийн илгээсэн барааг шалгана.",
    can: ["classify", "approve", "queue", "review", "history", "quote", "track"],
  },
  sales: {
    label: "Ложистик зохицуулагч",
    about: "Харилцагч бүртгэж, үнийн санал гаргаж, мэдүүлэгч, хугацаа, бичиг баримтыг хариуцна. Код батлахгүй.",
    can: ["classify", "history", "quote", "track", "assign", "customers"],
  },
  client: {
    label: "Харилцагч",
    about: "Өөрийн нэхэмжлэхийг илгээж, үр дүнгээ харна.",
    can: ["classify", "history"],
  },
};

/**
 * Who settles a code sent for checking. A declarant checks what clients and sales sent;
 * what a declarant sends goes up to a senior.
 */
export function canResolve(role: Role, submittedBy: Role): boolean {
  if (role === "senior") return true;
  return role === "broker" && (submittedBy === "client" || submittedBy === "sales");
}

/** What happened to a code between a declarant and a senior. */
export type EventKind = "escalate" | "return" | "resolve";

/** Whose turn it is on a code in review: the last hand-over decides, and before any, who sent it. */
export const holderOf = (submittedBy: Role, last?: EventKind | null): "broker" | "senior" =>
  last === "escalate" ? "senior" : last === "return" ? "broker" : submittedBy === "client" || submittedBy === "sales" ? "broker" : "senior";

/** Who is expected to check a row sent by this role. */
export const checkerOf = (submittedBy: Role): string =>
  submittedBy === "client" || submittedBy === "sales" ? "Мэдүүлэгч шалгана" : "Ахлах хянана";

export const isRole = (v: unknown): v is Role => typeof v === "string" && (ROLES as readonly string[]).includes(v);

export const can = (who: Role | Who, p: Permission): boolean => {
  if (typeof who === "string") return ROLE_INFO[who].can.includes(p);
  return ROLE_INFO[who.role].can.includes(p) || (!!who.admin && ROLE_INFO.admin.can.includes(p));
};

/** "Ахлах мэргэжилтэн, админ" */
export const roleLabel = (who: Who) => (who.admin && who.role !== "admin" ? `${ROLE_INFO[who.role].label}, админ` : ROLE_INFO[who.role].label);

/** Permissions as an administrator reads them when giving someone a role. */
export const PERMISSION_LABEL: Partial<Record<Permission, string>> = {
  classify: "Барааны код олох",
  approve: "Код батлах, мэдүүлсэн гэж тэмдэглэх",
  review: "Шалгуулахаар ирсэн кодыг шийдэх",
  track: "Ачааны төлөв, баримт, асуулт",
  assign: "Мэдүүлэгч, харилцагч, хугацаа тогтоох",
  quote: "Үнийн санал гаргах",
  customers: "Харилцагч бүртгэх",
  users: "Хэрэглэгч, эрх удирдах",
  company: "Компанийн тохиргоо, үйлдлийн бүртгэл",
};

/** What changes for a person whose rights go from one to the other. */
export function rightsDiff(from: Who, to: Who): { gained: string[]; lost: string[] } {
  const all = Object.keys(PERMISSION_LABEL) as Permission[];
  const pick = (a: Who, b: Who) => all.filter((p) => can(b, p) && !can(a, p)).map((p) => PERMISSION_LABEL[p]!);
  return { gained: pick(from, to), lost: pick(to, from) };
}

/**
 * Where a product goes when this role cannot settle it, as its button reads. Clients and sales hand it to a
 * declarant, a declarant to a senior; a senior settles it, so they get no such button.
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
  "/invoice": "classify",
  "/queue": "queue",
  "/history": "history",
  "/quote": "quote",
  "/quotes": "quote",
  "/users": "users",
  "/customers": "customers",
  "/audit": "company",
  "/company": "company",
  "/overview": "company",
};

export function canOpen(who: Role | Who, pathname: string): boolean {
  const p = PAGE_PERMISSION[`/${pathname.split("/")[1] ?? ""}`];
  return !p || can(who, p);
}

/** Where a role lands after login. A senior goes straight to the review queue; the dashboard shows the others their own work. */
export const homeOf = (role: Role) => (role === "senior" ? "/queue" : "/dashboard");

/** The brokerage's own work, in the workspace switch. */
export const OWN_WORK = "Өөрийн ажил";

/** The review page is a declarant's inbox (what clients sent) and a senior's review (what declarants sent). */
export const queueLabel = (role: Role) => (role === "broker" ? "Ирсэн бараа" : "Хянах бараа");
