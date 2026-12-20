// Failed and unusable replies from the backend (src/lib/api.ts). Run: npm test.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { afterEach, mock, test } from "node:test";

// The app imports "./health" without an extension; Node needs the ".ts".
registerHooks({
  resolve: (spec, ctx, next) => next(ctx.parentURL?.includes("/src/") && !ctx.parentURL.includes("/node_modules/") && /^\.\.?\//.test(spec) && !/\.\w+$/.test(spec) ? `${spec}.ts` : spec, ctx),
});
const { ApiError, classify, classifyChunked, classifyMany, codeInfo, errorText, extractRows, retryAfterSeconds } = await import("../src/lib/api.ts");

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
  mock.timers.reset();
});

const reply = (make) => (globalThis.fetch = async () => make());
const result = (description) => ({ description, code: "010121", candidates: [{ hs6: "010121" }] });
const fails = (run, kind, message) =>
  assert.rejects(run, (e) => {
    assert.ok(e instanceof ApiError, String(e));
    assert.equal(e.kind, kind);
    if (message) assert.equal(e.message, message);
    return true;
  });
const MALFORMED = "Серверээс буруу хариу ирлээ. Дахин оролдоно уу.";
const INCOMPLETE = "Серверээс дутуу хариу ирлээ. Дахин оролдоно уу.";

const TABLE = [
  [401, "config", "Системийн тохиргоо буруу байна."],
  [413, "invalid", "Илгээсэн мэдээллийн хэмжээ хэтэрсэн байна."],
  [422, "invalid", "Барааны нэр, тайлбараа шалгана уу."],
  [429, "busy", "Хэт олон удаа хандсан байна. Түр хүлээнэ үү."],
  [500, "server", "Серверт алдаа гарлаа."],
  [502, "offline", "Сервертэй холбогдож чадсангүй."],
  [503, "offline", "Үйлчилгээ түр ажиллахгүй байна."],
  [504, "offline", "Сервер хугацаандаа хариу өгсөнгүй."],
  [418, "server", "Серверт алдаа гарлаа."], // any other status
];
for (const [status, kind, message] of TABLE)
  test(`HTTP ${status}: its own message, with a JSON or an HTML body`, async () => {
    reply(() => Response.json({ detail: "server text" }, { status }));
    await fails(classify("x"), kind, message);
    reply(() => new Response("<html>error</html>", { status }));
    await fails(classify("x"), kind, message);
  });

test("no connection, and a connection lost while the reply is read", async () => {
  reply(() => {
    throw new TypeError("Failed to fetch");
  });
  await fails(classify("x"), "offline");
  reply(() => new Response(new ReadableStream({ start: (c) => c.error(new TypeError("network error")) })));
  await fails(classify("x"), "offline");
});

test("cancelling while the reply is read is not an error message", async () => {
  const c = new AbortController();
  reply(() => new Response(new ReadableStream({ pull: (s) => (c.abort(), s.error(c.signal.reason)) })));
  await assert.rejects(classifyMany(["x"], 15, c.signal), { name: "AbortError" });
});

test("malformed replies", async () => {
  for (const body of ["", "<html>", "{", "null", "[]", '"text"']) {
    reply(() => new Response(body));
    await fails(classify("x"), "server", MALFORMED);
  }
  const bad = [{}, { ...result("x"), code: null }, { ...result("x"), code: "1234" }, { ...result("x"), candidates: undefined }, { ...result("x"), candidates: [null] }, "text"];
  for (const r of bad) {
    reply(() => Response.json({ results: [r] }));
    await fails(classify("x"), "server", MALFORMED);
  }
});

test("missing results, and a count that does not match the request", async () => {
  for (const body of [{}, { results: null }, { results: [] }, { results: [result("a")] }, { results: [result("a"), null] }, { results: ["a", "b", "c"].map(result) }]) {
    reply(() => Response.json(body));
    await fails(classifyMany(["a", "b"]), "server", INCOMPLETE);
  }
});

test("a bad reply halfway keeps the products already classified", async () => {
  let n = 0;
  globalThis.fetch = async (_url, { body }) => (++n === 1 ? Response.json({ results: JSON.parse(body).items.map(result) }) : new Response("oops"));
  let done = [];
  await fails(classifyChunked(["a", "b", "c"], { chunkSize: 2, onProgress: (_d, _t, part) => (done = part) }), "server");
  assert.deepEqual(done.map((r) => r.description), ["a", "b"]);
});

test("Retry-After: seconds, a date, or nothing usable", async () => {
  mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-19T10:00:00Z") });
  assert.equal(retryAfterSeconds("45"), 45);
  assert.equal(retryAfterSeconds("Sat, 19 Dec 2026 10:01:30 GMT"), 90);
  for (const h of [null, "", "0", "-5", "soon", "Sat, 19 Dec 2026 09:00:00 GMT"]) assert.equal(retryAfterSeconds(h), undefined, String(h));
  const limited = (status, after) => reply(() => new Response("", { status, headers: { "Retry-After": after } }));
  limited(429, "3600");
  await fails(classify("x"), "busy", "Хэт олон удаа хандсан байна. Түр хүлээнэ үү. 60 минутын дараа дахин оролдоно уу.");
  limited(503, "30");
  await fails(classify("x"), "offline", "Үйлчилгээ түр ажиллахгүй байна. 30 секундийн дараа дахин оролдоно уу.");
});

test("supplier codes: unknown ones may be missing, but a bad reply is an error", async () => {
  reply(() => Response.json({ results: [{ hs6: "010121" }] }));
  assert.equal((await codeInfo(["010121", "999999"])).length, 1);
  reply(() => Response.json({}));
  await fails(codeInfo(["010121"]), "server", INCOMPLETE);
  reply(() => Response.json({ results: [null] }));
  await fails(codeInfo(["010121"]), "server", MALFORMED);
});

test("PDF rows: missing fields become empty, a bad reply is an error", async () => {
  reply(() => Response.json({ rows: [{ description: "sink", material: null }] }));
  assert.deepEqual(await extractRows("x"), [{ description: "sink", material: "", hs_code: "" }]);
  reply(() => Response.json({}));
  await fails(extractRows("x"), "server", INCOMPLETE);
  reply(() => Response.json({ rows: [null] }));
  await fails(extractRows("x"), "server", MALFORMED);
  reply(() => new Response("", { status: 404 }));
  await fails(extractRows("x"), "config");
});

test("unexpected errors are never shown in English", () => {
  assert.equal(errorText(new TypeError("x is undefined")), "Алдаа гарлаа. Дахин оролдоно уу.");
  assert.equal(errorText(new ApiError("Серверт алдаа гарлаа.", "server")), "Серверт алдаа гарлаа.");
});
