// Who hands a product to whom (src/lib/roles.ts). Run: npm test.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

registerHooks({
  resolve: (spec, ctx, next) => next(ctx.parentURL?.includes("/src/") && !ctx.parentURL.includes("/node_modules/") && /^\.\.?\//.test(spec) && !/\.\w+$/.test(spec) ? `${spec}.ts` : spec, ctx),
});
const { escalation, canResolve, canOpen, HOME, queueLabel, ROLES } = await import("../src/lib/roles.ts");

test("a client or sales hands a product to a declarant, never straight to a senior", () => {
  for (const role of ["client", "sales"]) assert.equal(escalation(role).label, "Мэдүүлэгчээр шалгуулах");
  // On a question they may simply not know; the declarant decides.
  for (const role of ["client", "sales"]) assert.deepEqual([escalation(role).ask, escalation(role).hint], ["Мэдэхгүй байна", "Мэдүүлэгч шийднэ"]);
});

test("a declarant hands it to a senior", () => {
  assert.deepEqual(escalation("broker"), { label: "Ахлахаар хянуулах", undo: "Хянуулахаа болих", ask: "Ахлахаар хянуулах" });
});

test("a senior and the admin settle it themselves, so they get no button", () => {
  assert.equal(escalation("senior"), null);
  assert.equal(escalation("admin"), null);
});

test("the button agrees with who may settle it", () => {
  assert.ok(canResolve("broker", "client") && canResolve("broker", "sales"));
  assert.ok(!canResolve("broker", "broker") && canResolve("senior", "broker"));
});

test("each role starts on its own work, on a page it may open", () => {
  assert.deepEqual(HOME, { admin: "/invoice", senior: "/queue", broker: "/queue", sales: "/quote", client: "/invoice" });
  for (const role of ROLES) assert.ok(canOpen(role, HOME[role]), role);
  assert.equal(queueLabel("broker").label, "Ирсэн");
  assert.equal(queueLabel("senior").label, "Хянах бараа");
});

test("the one-click demo login never opens the admin, and each button has an account", async () => {
  const { DEMO_PEOPLE, DEMO_ROLES, demoEmail } = await import("../src/lib/demo.ts");
  assert.equal(demoEmail("admin"), null);
  assert.ok(!DEMO_ROLES.includes("admin"));
  for (const role of DEMO_ROLES) assert.equal(demoEmail(role), DEMO_PEOPLE.find((p) => p.role === role).email);
});
