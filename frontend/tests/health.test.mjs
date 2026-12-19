// The four server states in the header (src/lib/health.ts), with mock /api/health replies.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { afterEach, test } from "node:test";

// The app imports "./health" without an extension; Node needs the ".ts".
registerHooks({
  resolve: (spec, ctx, next) => next(ctx.parentURL?.includes("/src/") && !ctx.parentURL.includes("/node_modules/") && /^\.\.?\//.test(spec) && !/\.\w+$/.test(spec) ? `${spec}.ts` : spec, ctx),
});
const { classify } = await import("../src/lib/api.ts");
const { health, onServerReport, outdated, serverMode, SERVER_LABEL } = await import("../src/lib/health.ts");

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

const ok = { status: "ok", model: "e5_jinchin_ft_v3", agent: "gemini-3.8-flash", codes: 5613 };

for (const [name, reply, mode] of [
  ["ML and Gemini", () => Response.json(ok), "ready"],
  ["Gemini disabled", () => Response.json({ ...ok, agent: null }), "search"],
  ["reply without the agent field", () => Response.json({ ...ok, agent: undefined }), "search"],
  ["status is not ok", () => Response.json({ ...ok, status: "loading" }), "offline"],
  ["proxy cannot reach the backend (502)", () => Response.json({ detail: "x" }, { status: 502 }), "offline"],
  ["wrong API key (401)", () => Response.json({ detail: "x" }, { status: 401 }), "offline"],
  ["reply is not JSON", () => new Response("<html>"), "offline"],
  ["reply is null", () => Response.json(null), "offline"],
  ["network error", () => Promise.reject(new TypeError("Failed to fetch")), "offline"],
])
  test(`${name}: ${mode}`, async () => {
    globalThis.fetch = async () => reply();
    assert.equal(serverMode(await health()), mode);
  });

test("waiting for a reply: checking", () => {
  assert.equal(serverMode("checking"), "checking");
});

test("labels", () => {
  assert.deepEqual(SERVER_LABEL, {
    ready: "Систем бэлэн",
    search: "Зөвхөн хайлтын горим",
    offline: "Холболт тасарсан",
    checking: "Холбогдож байна…",
  });
});

test("the header checks again only when a request shows the opposite", () => {
  assert.equal(outdated("offline", true), true);
  assert.equal(outdated("ready", false), true);
  assert.equal(outdated("search", false), true);
  assert.equal(outdated("ready", true), false);
  assert.equal(outdated("search", true), false);
  assert.equal(outdated("offline", false), false);
  assert.equal(outdated("checking", true), false);
  assert.equal(outdated("checking", false), false);
});

for (const [name, reply, expected] of [
  ["an answer", () => Response.json({ results: [{ description: "x", code: "610910", candidates: [] }] }), [true]],
  ["502", () => Response.json({ detail: "x" }, { status: 502 }), [false]],
  ["no connection", () => Promise.reject(new TypeError("Failed to fetch")), [false]],
  ["500: the server is there", () => Response.json({ detail: "x" }, { status: 500 }), []],
])
  test(`a request reports to the header: ${name}`, async () => {
    globalThis.fetch = async () => reply();
    const seen = [];
    const stop = onServerReport((answered) => seen.push(answered));
    await classify("x").catch(() => {});
    stop();
    assert.deepEqual(seen, expected);
  });
