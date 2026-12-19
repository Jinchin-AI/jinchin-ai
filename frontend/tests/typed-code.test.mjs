// A code the broker types by hand (src/lib/typed-code.ts, pickTyped in rows.ts). Run: npm test.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { afterEach, test } from "node:test";

registerHooks({
  resolve: (spec, ctx, next) => next(ctx.parentURL?.includes("/src/") && !ctx.parentURL.includes("/node_modules/") && /^\.\.?\//.test(spec) && !/\.\w+$/.test(spec) ? `${spec}.ts` : spec, ctx),
});
const { findCode } = await import("../src/lib/typed-code.ts");
const { newRow, pickTyped } = await import("../src/lib/rows.ts");

const nat = (code) => ({
  code, mn: code, en: code, tax_types: [], pref_countries: [], measure: "U", gaali_id: null, lab_required: false, gs_required: false, gs_license: false,
});
const cand = (hs6, ...nats) => ({ rank: 0, hs6, text: hs6, similarity: 0, nat_codes: nats.map((n) => nat(hs6 + n)) });
const TARIFF = [cand("870899", "00"), cand("870333", "11", "12"), { ...cand("999999"), nat_codes: undefined }];

const realFetch = globalThis.fetch;
afterEach(() => (globalThis.fetch = realFetch));
function serve(asked = []) {
  globalThis.fetch = async (_url, { body }) => {
    const { codes } = JSON.parse(body);
    asked.push(...codes);
    return Response.json({ results: TARIFF.filter((c) => codes.includes(c.hs6)) });
  };
  return asked;
}

test("6 and 8 digits, with or without dots", async () => {
  const asked = serve();
  for (const [typed, hs6, full] of [["8708.99", "870899", null], ["87089900", "870899", "87089900"], [" 8703.33.12 ", "870333", "87033312"]]) {
    const found = await findCode(typed);
    assert.deepEqual([found.cand.hs6, found.nat], [hs6, full]);
  }
  assert.deepEqual(asked, ["870899", "870899", "870333"]);
});

test("a code that cannot be declared is refused with the reason", async () => {
  const asked = serve();
  for (const typed of ["8708", "870899001", "тоормос"]) assert.match(await findCode(typed), /6 эсвэл 8 оронтой/);
  assert.deepEqual(asked, [], "nothing is asked for these");
  for (const typed of ["123456", "8708.99.15", "9999.99"]) assert.match(await findCode(typed), /БТКУС-д [\d.]+ код алга/);
});

test("the server's error is shown, not thrown", async () => {
  globalThis.fetch = async () => { throw new TypeError("offline"); };
  assert.equal(typeof (await findCode("8708.99")), "string");
});

const row = () => newRow({
  description: "Spare parts", code: "848790", code_text: "x", reason: "", gir_rule: null, confidence: 0.35, needs_review: true, decided_by: "agent",
  search_top: "848790", candidates: [cand("848790", "00")], nat_codes: [nat("84879000")],
});

test("a typed code is the clerk's decision", () => {
  const r = pickTyped(row(), TARIFF[0], null);
  assert.deepEqual([r.code, r.nat, r.state, r.edited], ["870899", "87089900", "ready", true]);
});

test("six digits with several 8-digit codes still need a choice; eight digits settle it", () => {
  const six = pickTyped(row(), TARIFF[1], null);
  assert.deepEqual([six.nat, six.state], [null, "check"]);
  const eight = pickTyped(row(), TARIFF[1], "87033312");
  assert.deepEqual([eight.nat, eight.state], ["87033312", "ready"]);
});

test("typing the AI's own code accepts it", () => {
  const r = pickTyped(row(), cand("848790", "00"), "84879000");
  assert.deepEqual([r.nat, r.state, r.edited], ["84879000", "ready", false]);
});
