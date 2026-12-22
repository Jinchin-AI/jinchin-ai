// Demo company with one user per role, in the local database (.data/jinchin.db), or in the store
// JINCHIN_REST_URL points to (a local PostgREST for tests). A real Supabase project needs --live.
// Passwords are random and written to demo-users.md next to the database (git-ignored). Run: npm run seed:demo
import { writeFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { dirname, join } from "node:path";

registerHooks({
  resolve: (spec, ctx, next) =>
    next(ctx.parentURL?.includes("/src/") && /^\.\.?\//.test(spec) && !/\.\w+$/.test(spec) ? `${spec}.ts` : spec, ctx),
});
const { addUser, createCompany, UserError } = await import("../src/lib/server/users.ts");
const { dbPath } = await import("../src/lib/server/db.ts");
const { remote } = await import("../src/lib/server/rest.ts");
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

if (remote() && !process.env.JINCHIN_REST_URL && !process.argv.includes("--live")) {
  console.error("SUPABASE_SECRET_KEY is set: this would write to the live Supabase. Add --live if that is meant.");
  process.exit(1);
}

const lines = [`# ${COMPANY}: demo logins (local only)`, "", "| Эрх | И-мэйл | Нууц үг |", "|---|---|---|"];
const [, adminName, adminEmail] = PEOPLE[0];
const adminPassword = newPassword();
let admin;
try {
  admin = await createCompany({ company: COMPANY, name: adminName, email: adminEmail, password: adminPassword });
} catch (e) {
  if (!(e instanceof UserError)) throw e;
  console.log(`Demo company already exists. Logins: ${join(dirname(dbPath()), "demo-users.md")}`);
  process.exit(0);
}
lines.push(`| ${ROLE_INFO.admin.label} | ${adminEmail} | ${adminPassword} |`);
for (const [role, name, email] of PEOPLE.slice(1)) {
  const password = newPassword();
  await addUser(admin.companyId, { name, email, role, password });
  lines.push(`| ${ROLE_INFO[role].label} | ${email} | ${password} |`);
}
const loginsFile = join(dirname(dbPath()), "demo-users.md");
writeFileSync(loginsFile, lines.join("\n") + "\n", { mode: 0o600 });
console.log(`Created ${COMPANY} with ${PEOPLE.length} users. Logins: ${loginsFile}`);
