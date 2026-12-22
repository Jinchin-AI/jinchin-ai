// Demo company with one user per role, in the local database (.data/jinchin.db), or in the store
// JINCHIN_REST_URL points to (a local PostgREST for tests). A real Supabase project needs --live.
// The brokerage serves two client companies, one workspace each. Run again on an existing demo company,
// it adds what is missing (client companies, client users) and leaves the rest as it is.
// Passwords are random and written to demo-users.md next to the database (git-ignored). Run: npm run seed:demo
import { appendFileSync, existsSync, writeFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { dirname, join } from "node:path";

registerHooks({
  resolve: (spec, ctx, next) =>
    next(ctx.parentURL?.includes("/src/") && /^\.\.?\//.test(spec) && !/\.\w+$/.test(spec) ? `${spec}.ts` : spec, ctx),
});
const { addClient, addUser, createCompany, findActiveUser, listClients, setClient, UserError } = await import("../src/lib/server/users.ts");
const { dbPath } = await import("../src/lib/server/db.ts");
const { remote } = await import("../src/lib/server/rest.ts");
const { newPassword } = await import("../src/lib/server/password.ts");
const { ROLE_INFO } = await import("../src/lib/roles.ts");
const { DEMO_CLIENTS, DEMO_COMPANY: COMPANY, DEMO_PEOPLE } = await import("../src/lib/demo.ts");

if (remote() && !process.env.JINCHIN_REST_URL && !process.argv.includes("--live")) {
  console.error("SUPABASE_SECRET_KEY is set: this would write to the live Supabase. Add --live if that is meant.");
  process.exit(1);
}

const loginsFile = join(dirname(dbPath()), "demo-users.md");
const lines = [];
const login = (role, email, password) => lines.push(`| ${ROLE_INFO[role].label} | ${email} | ${password} |`);

const [adminPerson, ...others] = DEMO_PEOPLE;
let companyId;
let created = false;
try {
  const password = newPassword();
  companyId = (await createCompany({ company: COMPANY, name: adminPerson.name, email: adminPerson.email, password })).companyId;
  login("admin", adminPerson.email, password);
  created = true;
} catch (e) {
  if (!(e instanceof UserError)) throw e;
  const admin = await findActiveUser(adminPerson.email);
  if (!admin) throw new Error("The demo admin exists but cannot be found as an active account.");
  companyId = admin.companyId;
}

const clients = new Map((await listClients(companyId)).map((c) => [c.name, c.id]));
for (const name of DEMO_CLIENTS) if (!clients.has(name)) clients.set(name, (await addClient(companyId, name)).id);

for (const p of others) {
  const clientId = p.client ? clients.get(p.client) : null;
  const existing = await findActiveUser(p.email);
  if (existing) {
    if (clientId && existing.clientId !== clientId) await setClient(companyId, existing.id, clientId);
    continue;
  }
  const password = newPassword();
  await addUser(companyId, { name: p.name, email: p.email, role: p.role, password, clientId });
  login(p.role, p.email, password);
}

if (created || !existsSync(loginsFile)) {
  writeFileSync(loginsFile, [`# ${COMPANY}: demo logins (local only)`, "", "| Эрх | И-мэйл | Нууц үг |", "|---|---|---|", ...lines].join("\n") + "\n", { mode: 0o600 });
} else if (lines.length) appendFileSync(loginsFile, lines.join("\n") + "\n");
console.log(`${created ? "Created" : "Updated"} ${COMPANY}: ${DEMO_CLIENTS.length} client companies, ${lines.length} new logins. Logins: ${loginsFile}`);
