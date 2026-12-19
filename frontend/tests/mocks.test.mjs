// Fake backend replies (src/lib/mocks). Run: npm test.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { afterEach, test } from "node:test";

registerHooks({
  resolve: (spec, ctx, next) => next(ctx.parentURL?.includes("/src/") && !ctx.parentURL.includes("/node_modules/") && /^\.\.?\//.test(spec) && !/\.\w+$/.test(spec) ? `${spec}.ts` : spec, ctx),
});
const { MOCKS, mockReply } = await import("../src/lib/mocks/index.ts");
const { ApiError, classifyMany, codeInfo } = await import("../src/lib/api.ts");
const { reclassify } = await import("../src/lib/clarify.ts");
const { badgeInfo } = await import("../src/lib/confidence.ts");
const { saveDecisions } = await import("../src/lib/decisions.ts");
const { natsFor } = await import("../src/lib/rows.ts");
const { serverMode } = await import("../src/lib/health.ts");

const realFetch = globalThis.fetch;
afterEach(() => (globalThis.fetch = realFetch));
const serve = (name) => (globalThis.fetch = async (url, init) => mockReply(name, url.replace("/api/", ""), init?.body));
const one = async (name) => (serve(name), (await classifyMany(["zztest"]))[0]);

test("every JSON file in the folder can be selected", () => {
  const files = readdirSync(new URL("../src/lib/mocks/", import.meta.url)).filter((f) => f.endsWith(".json"));
  assert.deepEqual(files.map((f) => f.replace(".json", "")).sort(), [...MOCKS.keys()].sort());
});

test("each mock shows the case it is named after", async () => {
  const success = await one("success");
  assert.equal(badgeInfo(success).ready, true);

  const asks = await one("clarification");
  assert.ok(asks.clarifying_question && asks.quick_replies.length > 1);

  const low = await one("low-confidence");
  assert.ok(low.decided_by === "agent" && low.confidence < 0.7 && !low.clarifying_question);

  const search = await one("retrieval-only");
  assert.ok(search.decided_by === "retrieval" && search.confidence === null);

  const many = await one("multiple-national-codes");
  assert.ok(natsFor(many, many.code).length > 1);

  const none = await one("missing-national-code");
  assert.equal(natsFor(none, none.code).length, 0);

  for (const r of [asks, low, search, many, none]) assert.equal(badgeInfo(r).ready, false);
});

test("server-error fails with the site's own message", async () => {
  await assert.rejects(one("server-error"), (e) => e instanceof ApiError && e.status === 500);
});

test("one result per product, with the product's own text", async () => {
  serve("success");
  assert.deepEqual((await classifyMany(["a", "b", "c"])).map((r) => r.description), ["a", "b", "c"]);
});

test("answering the question settles it", async () => {
  serve("clarification");
  const next = await reclassify("shirt", [], "Q", "Сүлжмэл");
  assert.equal(next.clarifying_question ?? null, null);
  assert.equal(next.code, "610910");
});

test("supplier codes and server status", async () => {
  serve("success");
  assert.deepEqual((await codeInfo(["610910", "010121"])).map((c) => c.hs6), ["610910"]);
  const mode = async (name) => serverMode(await mockReply(name, "health").json());
  assert.equal(await mode("success"), "ready");
  assert.equal(await mode("retrieval-only"), "search");
});

test("a misspelled name is an error, never the real backend", async () => {
  const error = console.error;
  console.error = () => {};
  const res = mockReply("sucess", "classify", "{}");
  console.error = error;
  assert.equal(res.status, 500);
});

test("the route uses mocks only in development", () => {
  const route = readFileSync(new URL("../src/app/api/[...path]/route.ts", import.meta.url), "utf8");
  assert.match(route, /if \(process\.env\.NODE_ENV === "development" && process\.env\.JINCHIN_MOCK\) \{\r?\n.*import\("@\/lib\/mocks"\)/);
  assert.equal(route.match(/mocks"/g).length, 1);
});

test("a fake result is never saved to the history", async () => {
  globalThis.fetch = async () => assert.fail("nothing may be sent");
  const r = MOCKS.get("success").body.results[0];
  const row = { description: "zztest", suggested_code: r.code, chosen_code: r.code, status: "accepted", candidates: [], model: r.model };
  await assert.rejects(saveDecisions([{ ...row, model: "gemini" }, row]), /Туршилтын/);
});
