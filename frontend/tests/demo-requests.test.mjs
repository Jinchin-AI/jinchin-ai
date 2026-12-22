// Demo requests from the public form. In-memory database. Run: npm test.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

registerHooks({
  resolve: (spec, ctx, next) =>
    next(ctx.parentURL?.includes("/src/") && !ctx.parentURL.includes("/node_modules/") && /^\.\.?\//.test(spec) && !/\.\w+$/.test(spec) ? `${spec}.ts` : spec, ctx),
});
process.env.JINCHIN_DB = ":memory:";
const { saveDemoRequest } = await import("../src/lib/server/demo-requests.ts");
const { getDb } = await import("../src/lib/server/db.ts");

const good = { name: " Бат ", company: "Туршилт ХХК", email: " Bat@Demo.Test ", phone: "", volume: "11–50", message: "" };
const rows = () => getDb().prepare("SELECT * FROM demo_requests").all();

test("a request is kept, tidied, with empty fields left out", async () => {
  await saveDemoRequest(good);
  const [r] = rows();
  assert.deepEqual([r.name, r.email, r.phone, r.monthly_volume, r.message], ["Бат", "bat@demo.test", null, "11–50", null]);
  await saveDemoRequest({ ...good, volume: "олон" });
  assert.equal(rows()[1].monthly_volume, null);
});

test("a request without a name, a real email or a sane length is refused and not kept", async () => {
  const before = rows().length;
  await assert.rejects(saveDemoRequest({ ...good, name: "  " }), /Нэр/);
  await assert.rejects(saveDemoRequest({ ...good, email: "bat" }), /Имэйл/);
  await assert.rejects(saveDemoRequest({ ...good, company: "x".repeat(101) }), /урт/);
  await assert.rejects(saveDemoRequest({ ...good, message: "x".repeat(1001) }), /1000/);
  assert.equal(rows().length, before);
});
