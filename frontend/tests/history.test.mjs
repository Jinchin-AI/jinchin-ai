// Saving exported rows to the history: errors are reported and a retry makes no duplicates. Run: npm test.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { afterEach, mock, test } from "node:test";

registerHooks({
  resolve: (spec, ctx, next) => next(ctx.parentURL?.includes("/src/") && !ctx.parentURL.includes("/node_modules/") && /^\.\.?\//.test(spec) && !/\.\w+$/.test(spec) ? `${spec}.ts` : spec, ctx),
});
process.env.NEXT_PUBLIC_SUPABASE_URL = "http://supabase.test";
process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "test";
const { listDecisions, loadMemory, newId, resolveDecision, saveDecisions, StorageError } = await import("../src/lib/decisions.ts");
const { toSave } = await import("../src/lib/export-history.ts");

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

const row = (state, code = "610910", over = {}) => ({
  source: `item ${code}`, code, nat: `${code}10`, state, result: { code, candidates: [], reason: "" }, ...over,
});

/** A small decisions table that follows "on conflict (id) do nothing". `answer(n)` can replace reply number n. */
function table(answer = () => null) {
  const stored = new Map();
  let n = 0;
  globalThis.fetch = async (url, init) => {
    if (!String(url).includes("/rest/v1/decisions")) return Response.json({ msg: "off" }, { status: 422 });
    const bad = answer(++n, "before");
    if (bad) return bad;
    assert.match(String(url), /on_conflict=id/);
    assert.match(new Headers(init.headers).get("prefer"), /resolution=ignore-duplicates/);
    for (const r of JSON.parse(init.body)) if (!stored.has(r.id)) stored.set(r.id, r);
    const lost = answer(n, "after");
    if (lost) throw lost;
    return new Response(null, { status: 201 });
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
  const stored = table((n, when) => (n === 1 && when === "after" ? new TypeError("Failed to fetch") : null));
  const list = toSave([row("ready"), row("senior")], {}, []).map((u) => u.decision);
  await assert.rejects(saveDecisions(list), (e) => e instanceof StorageError && /холбогдож/.test(e.message));
  await saveDecisions(list);
  assert.equal(stored.size, 2);
});

test("a database error is reported with its message", async () => {
  table(() => Response.json({ code: "42501", message: "permission denied" }, { status: 403 }));
  await assert.rejects(saveDecisions([toSave([row("ready")], {}, [])[0].decision]), /Мэдээллийн сан хүсэлтийг хүлээж авсангүй.*42501: permission denied/);
});

test("database without the audit columns: saved without them, with the same id", async () => {
  const stored = table((n, when) => (n === 1 && when === "before" ? Response.json({ code: "PGRST204", message: "x" }, { status: 400 }) : null));
  const { decision } = toSave([row("ready")], {}, [])[0];
  await saveDecisions([decision]);
  assert.ok(stored.has(decision.id));
  assert.ok(!("nat_code" in stored.get(decision.id)));
});

test("a review that someone else already resolved", async () => {
  globalThis.fetch = async (url) =>
    String(url).includes("/rest/v1/decisions")
      ? Response.json({ code: "PGRST116", message: "Cannot coerce the result to a single JSON object" }, { status: 406 })
      : Response.json({ msg: "off" }, { status: 422 });
  await assert.rejects(resolveDecision(newId(), "610910", null), (e) => e instanceof StorageError && /аль хэдийн хянасан/.test(e.message));
});

test("a database that never answers: every call stops waiting", async () => {
  const realTimeout = AbortSignal.timeout;
  const limits = [];
  mock.method(AbortSignal, "timeout", (ms) => (limits.push(ms), realTimeout.call(AbortSignal, 20)));
  globalThis.fetch = () => new Promise(() => {});
  const hold = setTimeout(() => {}, 5000); // AbortSignal.timeout alone does not keep Node running
  try {
    for (const call of [() => listDecisions(), () => loadMemory(), () => resolveDecision(newId(), "610910", null), () => saveDecisions([toSave([row("ready")], {}, [])[0].decision])])
      await assert.rejects(call(), (e) => e instanceof StorageError && /хариу өгсөнгүй/.test(e.message));
  } finally {
    clearTimeout(hold);
    mock.restoreAll();
  }
  assert.deepEqual(limits, [20000, 8000, 20000, 20000]);
});
