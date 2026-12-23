// Saving exported rows to the history: errors are reported and a retry makes no duplicates. Run: npm test.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { afterEach, mock, test } from "node:test";

registerHooks({
  resolve: (spec, ctx, next) => next(ctx.parentURL?.includes("/src/") && !ctx.parentURL.includes("/node_modules/") && /^\.\.?\//.test(spec) && !/\.\w+$/.test(spec) ? `${spec}.ts` : spec, ctx),
});
const { forServer, listDecisions, loadMemory, MAX_CANDIDATES, newId, resolveDecision, saveDecisions, StorageError } = await import("../src/lib/decisions.ts");
const { toSave } = await import("../src/lib/export-history.ts");

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

const row = (state, code = "610910", over = {}) => ({
  source: `item ${code}`, code, nat: `${code}10`, state, result: { code, candidates: [], reason: "" }, ...over,
});

/** The site's /api/decisions, keeping rows by id the way the server does. `answer(n)` can replace reply number n. */
function server(answer = () => null) {
  const stored = new Map();
  let n = 0;
  globalThis.fetch = async (url, init) => {
    assert.equal(String(url), "/api/decisions");
    assert.equal(init.method, "POST");
    const bad = answer(++n, "before");
    if (bad) return bad;
    for (const r of JSON.parse(init.body).rows) if (!stored.has(r.id)) stored.set(r.id, r);
    const lost = answer(n, "after");
    if (lost) throw lost;
    return Response.json({ saved: 1 });
  };
  return stored;
}

test("ids are valid and different", () => {
  const ids = Array.from({ length: 100 }, newId);
  assert.ok(ids.every((id) => /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id)));
  assert.equal(new Set(ids).size, 100);
});

test("only decided rows are saved: ready as accepted, senior as review", () => {
  const rows = [row("ready"), row("check"), row("senior"), row("ready", "620520", { fromMemory: true })];
  assert.deepEqual(toSave(rows, {}, []).map((u) => [u.index, u.decision.status]), [[0, "accepted"], [2, "review"]]);
});

test("saved rows are not saved again until the decision changes", () => {
  const [first] = toSave([row("ready")], {}, []);
  const saved = { 0: first.sig };
  assert.deepEqual(toSave([row("ready")], saved, []), []);
  const [changed] = toSave([row("ready", "620520")], saved, []);
  assert.notEqual(changed.decision.id, first.decision.id);
});

test("after a failed save the same decision keeps its id, a changed one gets a new id", () => {
  const failed = toSave([row("ready"), row("ready")], {}, []);
  const again = toSave([row("ready"), row("senior")], {}, failed);
  assert.equal(again[0].decision.id, failed[0].decision.id);
  assert.notEqual(again[1].decision.id, failed[1].decision.id);
});

test("saved, but the answer was lost: saving again makes no duplicates", async () => {
  const stored = server((n, when) => (n === 1 && when === "after" ? new TypeError("Failed to fetch") : null));
  const list = toSave([row("ready"), row("senior")], {}, []).map((u) => u.decision);
  await assert.rejects(saveDecisions(list), (e) => e instanceof StorageError && /холбогдож/.test(e.message));
  await saveDecisions(list);
  assert.equal(stored.size, 2);
});

test("a refused save is reported with the server's reason", async () => {
  server(() => Response.json({ detail: "Буруу мэдээлэл: код" }, { status: 422 }));
  await assert.rejects(saveDecisions([toSave([row("ready")], {}, [])[0].decision]), /хүлээж авсангүй.*Буруу мэдээлэл: код/);
});

test("signed out while saving: a plain message, no raw error", async () => {
  globalThis.fetch = async () => Response.json({ detail: "x" }, { status: 401, headers: { "x-jinchin-signin": "1" } });
  await assert.rejects(saveDecisions([toSave([row("ready")], {}, [])[0].decision]), (e) => e instanceof StorageError && /Дахин нэвтэрнэ/.test(e.message));
});

test("a review that someone else already resolved", async () => {
  globalThis.fetch = async (url, init) => {
    assert.match(String(url), /^\/api\/decisions\/[0-9a-f-]{36}$/);
    assert.equal(init.method, "PATCH");
    return Response.json({ detail: "Энэ барааг аль хэдийн хянасан байна. Жагсаалтаа шинэчилнэ үү." }, { status: 409 });
  };
  await assert.rejects(resolveDecision(newId(), "610910", "61091000", null), (e) => e instanceof StorageError && /аль хэдийн хянасан/.test(e.message));
});

test("list and memory ask the server and keep the newest code per description", async () => {
  const urls = [];
  globalThis.fetch = async (url) => {
    urls.push(String(url));
    if (String(url).startsWith("/api/memory")) {
      return Response.json([
        { description: "Cotton T-shirt", chosen_code: "610910" },
        { description: "cotton  t-shirt", chosen_code: "610990" },
      ]);
    }
    return Response.json([]);
  };
  await listDecisions("review", 50);
  const memory = await loadMemory();
  assert.deepEqual(urls, ["/api/decisions?limit=50&status=review", "/api/memory"]);
  assert.equal(memory.size, 1);
  assert.equal([...memory.values()][0].code, "610910");
});

test("a server that never answers: every call stops waiting", async () => {
  const realTimeout = AbortSignal.timeout;
  const limits = [];
  mock.method(AbortSignal, "timeout", (ms) => (limits.push(ms), realTimeout.call(AbortSignal, 20)));
  globalThis.fetch = () => new Promise(() => {});
  const hold = setTimeout(() => {}, 5000); // AbortSignal.timeout alone does not keep Node running
  try {
    for (const call of [() => listDecisions(), () => loadMemory(), () => resolveDecision(newId(), "610910", "61091000", null), () => saveDecisions([toSave([row("ready")], {}, [])[0].decision])])
      await assert.rejects(call(), (e) => e instanceof StorageError && /хариу өгсөнгүй/.test(e.message));
  } finally {
    clearTimeout(hold);
    mock.restoreAll();
  }
  assert.deepEqual(limits, [20000, 8000, 20000, 20000]);
});

test("a code with 45 candidates is sent with 30, the AI's and the chosen code kept", () => {
  const cands = Array.from({ length: 45 }, (_, i) => ({ rank: i + 1, hs6: String(610000 + i), text: "t", similarity: 0.5 }));
  const [r] = forServer([{ description: "apron", suggested_code: "610040", chosen_code: "610044", status: "review", candidates: cands }]);
  assert.equal(r.candidates.length, MAX_CANDIDATES);
  assert.ok(r.candidates.some((c) => c.hs6 === "610040") && r.candidates.some((c) => c.hs6 === "610044"));
  assert.deepEqual(r.candidates.slice(0, 3).map((c) => c.hs6), ["610000", "610001", "610002"]);
  const [few] = forServer([{ description: "shirt", suggested_code: "610000", chosen_code: "610000", status: "review", candidates: cands.slice(0, 15) }]);
  assert.equal(few.candidates.length, 15);
});
