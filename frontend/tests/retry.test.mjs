// Sending an invoice in parts: HTTP 429, cancelling, and no repeated products (src/lib/api.ts). Run: npm test.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { afterEach, mock, test } from "node:test";

// The app imports "./health" without an extension; Node needs the ".ts".
registerHooks({
  resolve: (spec, ctx, next) => next(ctx.parentURL?.includes("/src/") && !ctx.parentURL.includes("/node_modules/") && /^\.\.?\//.test(spec) && !/\.\w+$/.test(spec) ? `${spec}.ts` : spec, ctx),
});
const { ApiError, classifyChunked, codeInfo, untilAborted } = await import("../src/lib/api.ts");

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
  mock.timers.reset();
});

const items = Array.from({ length: 7 }, (_, i) => `item ${i + 1}`);
const ok = (sent) => Response.json({ results: sent.map((description) => ({ description, code: "010121", candidates: [] })) });
const busy = (after) =>
  Response.json({ detail: "busy" }, { status: 429, headers: after === undefined ? {} : { "Retry-After": String(after) } });

/** `reply(n, sent)` answers request number n (from 1). Returns the list of what was sent. */
function server(reply) {
  const sent = [];
  globalThis.fetch = async (_url, { body, signal }) => {
    signal?.throwIfAborted();
    const data = JSON.parse(body);
    sent.push(data.items ?? data.codes);
    return reply(sent.length, sent.at(-1));
  };
  return sent;
}
const settle = async () => {
  for (let i = 0; i < 50; i++) await Promise.resolve();
  await new Promise((r) => setImmediate(r));
};

test("429: waits as long as the server asks, then sends only the refused products again", async () => {
  mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const sent = server((n, part) => (n === 2 ? busy(60) : ok(part)));
  const waits = [];
  const run = classifyChunked(items, { chunkSize: 3, onWait: (t) => waits.push(t) });
  await settle();
  assert.equal(sent.length, 2);
  assert.deepEqual(waits, [60_000]);
  mock.timers.tick(59_000);
  await settle();
  assert.equal(sent.length, 2, "not sent early");
  mock.timers.tick(1_000);
  const results = await run;
  assert.deepEqual(results.map((r) => r.description), items);
  assert.deepEqual(sent, [items.slice(0, 3), items.slice(3, 6), items.slice(3, 6), items.slice(6)]);
  assert.deepEqual(waits, [60_000, null]);
});

test("429 without Retry-After: waits one minute", async () => {
  mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const waits = [];
  server((n, part) => (n === 1 ? busy() : ok(part)));
  const run = classifyChunked(items, { onWait: (t) => waits.push(t) });
  await settle();
  mock.timers.tick(60_000);
  await run;
  assert.equal(waits[0], 60_000);
});

test("429 for an hour: reported at once, finished products already delivered", async () => {
  const sent = server((n, part) => (n === 2 ? busy(3600) : ok(part)));
  let done = [];
  await assert.rejects(
    classifyChunked(items, { chunkSize: 3, onProgress: (_d, _t, part) => (done = part) }),
    (e) => e instanceof ApiError && e.kind === "busy" && e.retryAfter === 3600,
  );
  assert.equal(done.length, 3);
  assert.equal(sent.length, 2);
});

test("429 every time: gives up after 3 waits", async () => {
  mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const sent = server(() => busy(1));
  const run = assert.rejects(classifyChunked(items), (e) => e.kind === "busy");
  for (let i = 0; i < 5; i++) {
    await settle();
    mock.timers.tick(1_000);
  }
  await run;
  assert.equal(sent.length, 4);
});

test("other errors are not sent again", async () => {
  const sent = server(() => Response.json({}, { status: 500 }));
  await assert.rejects(classifyChunked(items), (e) => e.kind === "server");
  assert.equal(sent.length, 1);
});

test("cancelled while waiting: stops at once and sends nothing more", async () => {
  const sent = server(() => busy(60));
  const c = new AbortController();
  const waits = [];
  const run = classifyChunked(items, { signal: c.signal, onWait: (t) => waits.push(t) });
  await settle();
  c.abort();
  await assert.rejects(run, { name: "AbortError" });
  assert.equal(sent.length, 1);
  assert.equal(waits.at(-1), null);
});

test("cancelled between parts: the next part is not sent", async () => {
  const sent = server((_n, part) => ok(part));
  const c = new AbortController();
  await assert.rejects(classifyChunked(items, { chunkSize: 3, signal: c.signal, onProgress: () => c.abort() }), { name: "AbortError" });
  assert.equal(sent.length, 1);
});

test("cancelling does not wait for work that cannot be cancelled", async () => {
  const c = new AbortController();
  const run = untilAborted(new Promise(() => {}), c.signal);
  c.abort();
  await assert.rejects(run, { name: "AbortError" });
});

test("supplier codes: more than 200 are all sent, in parts", async () => {
  const codes = Array.from({ length: 250 }, (_, i) => String(100000 + i));
  const sent = server((_n, part) => Response.json({ results: part.map((hs6) => ({ hs6 })) }));
  assert.equal((await codeInfo(codes)).length, 250);
  assert.deepEqual(sent.map((s) => s.length), [200, 50]);
});
