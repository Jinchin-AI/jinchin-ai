// Demo company with one user per role, in the local database (.data/jinchin.db).
// Passwords are random and written to demo-users.md next to the database (git-ignored). Run: npm run seed:demo
import { writeFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { dirname, join } from "node:path";

registerHooks({
  resolve: (spec, ctx, next) =>
    next(ctx.parentURL?.includes("/src/") && /^\.\.?\//.test(spec) && !/\.\w+$/.test(spec) ? `${spec}.ts` : spec, ctx),
});
const { addUser, createCompany, getUser, listUsers, normalEmail } = await import("../src/lib/server/users.ts");
const { dbPath, getDb } = await import("../src/lib/server/db.ts");
const { newPassword } = await import("../src/lib/server/password.ts");
const { ROLE_INFO } = await import("../src/lib/roles.ts");

const COMPANY = "Туршилтын ложистик ХХК";
const PEOPLE = [
  ["admin", "Админ Туршилт", "admin@demo.test"],
  ["senior", "Ахлах Туршилт", "senior@demo.test"],
  ["broker", "Мэдүүлэгч Туршилт", "broker@demo.test"],
  ["sales", "Борлуулалт Туршилт", "sales@demo.test"],
  ["client", "Харилцагч Туршилт", "client@demo.test"],
];

const existing = getDb().prepare("SELECT id FROM users WHERE email = ?").get(normalEmail(PEOPLE[0][2]));
if (existing) {
  const u = getUser(String(existing.id));
  console.log(`Demo company already exists (${listUsers(u.companyId).length} users). Logins: ${join(dirname(dbPath()), "demo-users.md")}`);
  process.exit(0);
}

const lines = [`# ${COMPANY}: demo logins (local only)`, "", "| Эрх | И-мэйл | Нууц үг |", "|---|---|---|"];
const [, adminName, adminEmail] = PEOPLE[0];
const adminPassword = newPassword();
const admin = await createCompany({ company: COMPANY, name: adminName, email: adminEmail, password: adminPassword });
lines.push(`| ${ROLE_INFO.admin.label} | ${adminEmail} | ${adminPassword} |`);
for (const [role, name, email] of PEOPLE.slice(1)) {
  const password = newPassword();
  await addUser(admin.companyId, { name, email, role, password });
  lines.push(`| ${ROLE_INFO[role].label} | ${email} | ${password} |`);
}
const loginsFile = join(dirname(dbPath()), "demo-users.md");
writeFileSync(loginsFile, lines.join("\n") + "\n", { mode: 0o600 });
console.log(`Created ${COMPANY} with ${PEOPLE.length} users. Logins: ${loginsFile}`);
