// The four server states in the header (src/lib/health.ts), with mock /api/health replies.
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { health, serverMode, SERVER_LABEL } from "../src/lib/health.ts";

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
