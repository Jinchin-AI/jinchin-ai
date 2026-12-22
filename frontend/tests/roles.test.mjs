// Who hands a product to whom (src/lib/roles.ts). Run: npm test.
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

registerHooks({
  resolve: (spec, ctx, next) => next(ctx.parentURL?.includes("/src/") && !ctx.parentURL.includes("/node_modules/") && /^\.\.?\//.test(spec) && !/\.\w+$/.test(spec) ? `${spec}.ts` : spec, ctx),
});
const { can, escalation, canResolve, canOpen, homeOf, rightsDiff, ROLES, WORK_ROLES } = await import("../src/lib/roles.ts");
const { navFor } = await import("../src/lib/nav.ts");
const { DASHBOARD, panelsFor } = await import("../src/lib/dashboard-layout.ts");

test("a client or sales hands a product to a declarant, never straight to a senior", () => {
  for (const role of ["client", "sales"]) assert.equal(escalation(role).label, "Мэдүүлэгчээр шалгуулах");
  // On a question they may simply not know; the declarant decides.
  for (const role of ["client", "sales"]) assert.deepEqual([escalation(role).ask, escalation(role).hint], ["Мэдэхгүй байна", "Мэдүүлэгч шийднэ"]);
});

test("a declarant hands it to a senior", () => {
  assert.deepEqual(escalation("broker"), { label: "Ахлахаар хянуулах", undo: "Хянуулахаа болих", ask: "Ахлахаар хянуулах" });
});

test("a senior settles it, and an administrator does no such work, so they get no button", () => {
  assert.equal(escalation("senior"), null);
  assert.equal(escalation("admin"), null);
});

test("the button agrees with who may settle it", () => {
  assert.ok(canResolve("broker", "client") && canResolve("broker", "sales"));
  assert.ok(!canResolve("broker", "broker") && canResolve("senior", "broker"));
});

test("each role has its own start page, first in its menu, and the menu holds only pages it may open", () => {
  assert.deepEqual(Object.fromEntries(ROLES.map((r) => [r, homeOf(r)])), { admin: "/dashboard", senior: "/queue", broker: "/dashboard", sales: "/dashboard", client: "/dashboard" });
  for (const role of ROLES) {
    const menu = navFor({ role });
    assert.equal(menu[0].href, homeOf(role), role);
    for (const { href } of menu) assert.ok(canOpen(role, href), `${role} ${href}`);
  }
  const hrefs = (role) => navFor({ role }).map((n) => n.href);
  for (const page of ["/queue", "/quote", "/customers", "/users", "/audit"]) assert.ok(!hrefs("client").includes(page), page);
  for (const role of ["senior", "broker", "sales", "client"]) for (const page of ["/users", "/audit"]) assert.ok(!canOpen(role, page), `${role} ${page}`);
  assert.ok(!canOpen("broker", "/customers/anything"));
  assert.equal(navFor({ role: "broker" }).find((n) => n.href === "/queue").label, "Ирсэн бараа");
});

test("a dashboard lists only panels and buttons its role has permission for", () => {
  for (const role of ROLES) {
    assert.deepEqual(panelsFor(role), DASHBOARD[role].panels, role);
    for (const a of DASHBOARD[role].actions) assert.ok(canOpen(role, a.href), `${role} ${a.href}`);
  }
  // recentFacts refuses clients, and the log and the people are not theirs to read.
  assert.deepEqual(DASHBOARD.client.sources, ["ships"]);
  for (const role of ["senior", "broker", "sales", "client"]) assert.ok(!DASHBOARD[role].sources.includes("log"), role);
});

test("running the company and working on its goods are two rights", () => {
  for (const p of ["classify", "approve", "review", "track", "assign", "quote", "customers"]) assert.ok(!can("admin", p), p);
  for (const page of ["/invoice", "/lookup", "/quotes", "/customers"]) assert.ok(!canOpen("admin", page), page);
  for (const page of ["/users", "/audit", "/company", "/queue", "/shipments", "/history"]) assert.ok(canOpen("admin", page), page);
  assert.ok(!canResolve("admin", "client"));
  for (const role of WORK_ROLES) {
    const both = { role, admin: true };
    // Neither right takes anything from the other, nor adds to it.
    for (const p of ["users", "company"]) assert.ok(can(both, p) && !can({ role, admin: false }, p) && !can(role, p));
    for (const p of ["approve", "review", "customers"]) assert.equal(can(both, p), can(role, p), `${role} ${p}`);
    const menu = navFor(both).map((n) => n.href);
    assert.equal(menu[0], homeOf(role));
    assert.equal(menu.at(-1), "/account");
    assert.equal(new Set(menu).size, menu.length);
    for (const page of ["/overview", "/users", "/audit", "/company"]) assert.ok(menu.includes(page) && !navFor({ role }).some((n) => n.href === page), page);
  }
  const d = rightsDiff({ role: "broker" }, { role: "sales" });
  assert.ok(d.lost.some((l) => /Код батлах/.test(l)) && d.gained.some((l) => /Харилцагч бүртгэх/.test(l)));
  assert.deepEqual(rightsDiff({ role: "senior", admin: true }, { role: "senior", admin: true }), { gained: [], lost: [] });
});

test("the one-click demo offers all five roles; on a public site its accounts change no person or company setting", async () => {
  const { DEMO_PEOPLE, DEMO_ROLES, demoEmail, demoLocked } = await import("../src/lib/demo.ts");
  assert.deepEqual([...DEMO_ROLES].sort(), [...ROLES].sort());
  for (const role of DEMO_ROLES) assert.equal(demoEmail(role), DEMO_PEOPLE.find((p) => p.role === role).email);
  const site = { JINCHIN_DEMO_LOGIN: "1", NODE_ENV: "production" };
  assert.equal(demoLocked("admin@demo.test", site), true);
  assert.equal(demoLocked("someone@company.test", site), false);
  assert.equal(demoLocked("admin@demo.test", { ...site, NODE_ENV: "development" }), false);
  // Every change of a person or of the company asks first.
  for (const f of ["users", "company"]) {
    const src = readFileSync(new URL(`../src/app/${f}/actions.ts`, import.meta.url), "utf8");
    assert.equal(src.match(/requireUser\(/g).length, src.match(/demoLocked\(me\.email\)/g).length, f);
  }
});
