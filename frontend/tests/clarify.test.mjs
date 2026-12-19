// Answering the AI's questions (src/lib/clarify.ts). Run: npm test.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { afterEach, test } from "node:test";

registerHooks({
  resolve: (spec, ctx, next) => next(ctx.parentURL?.includes("/src/") && !ctx.parentURL.includes("/node_modules/") && /^\.\.?\//.test(spec) && !/\.\w+$/.test(spec) ? `${spec}.ts` : spec, ctx),
});
const { answersOf, codeLabel, reclassify, withAnswers } = await import("../src/lib/clarify.ts");
const { canRetry, ApiError } = await import("../src/lib/api.ts");
const { newRow, checkReason } = await import("../src/lib/rows.ts");
const { badgeInfo } = await import("../src/lib/confidence.ts");

const realFetch = globalThis.fetch;
afterEach(() => (globalThis.fetch = realFetch));

const nat = { code: "61091000", mn: "Хөвөн", en: "Cotton", tax_types: [], pref_countries: [] };
const result = (over = {}) => ({
  description: "shirt", code: "610910", code_text: "T-shirts", reason: "", gir_rule: null, confidence: 0.95, needs_review: false,
  decided_by: "agent", search_top: "610910", clarifying_question: null, nat_codes: [nat],
  candidates: [{ rank: 1, hs6: "610910", text: "A > B > T-shirts", similarity: 0.9, nat_codes: [nat] }, { rank: 2, hs6: "620520", text: "A > Shirts", similarity: 0.8 }],
  ...over,
});
const server = (over) => {
  const sent = [];
  globalThis.fetch = async (_u, { body }) => {
    sent.push(JSON.parse(body).items[0]);
    return Response.json({ results: [result(over)] });
  };
  return sent;
};
const step = (question, answer) => ({ question, answer, from: { code: "", name: "" }, to: { code: "", name: "" } });

test("a second answer is sent together with the first", async () => {
  const sent = server();
  await reclassify("shirt", [], "Сүлжмэл үү?", "Сүлжмэл");
  await reclassify("shirt", [step("Сүлжмэл үү?", "Сүлжмэл")], "Материал?", "Хөвөн");
  assert.deepEqual(sent, ["shirt (Сүлжмэл)", "shirt (Сүлжмэл, Хөвөн)"]);
});

test("the same question answered again: only the latest answer counts", () => {
  assert.deepEqual(answersOf([step("Q1", "a"), step("Q2", "b"), step("Q1 ", "c")]), ["c", "b"]);
});

test("a very long description never pushes the answers out", () => {
  const text = withAnswers("x".repeat(1000), ["Сүлжмэл", "Хөвөн"]);
  assert.equal(text.length, 1000);
  assert.ok(text.endsWith(" (Сүлжмэл, Хөвөн)"));
  assert.equal(withAnswers("shirt", []), "shirt");
});

test("Gemini failed while reclassifying: an error to retry, not a worse result", async () => {
  server({ decided_by: "retrieval", confidence: null, needs_review: true });
  await assert.rejects(reclassify("shirt", [], "Q", "a"), (e) => e instanceof ApiError && canRetry(e));
});

test("retry is offered only when it can help", () => {
  for (const kind of ["offline", "server", "busy"]) assert.equal(canRetry(new ApiError("", kind)), true);
  for (const kind of ["invalid", "config"]) assert.equal(canRetry(new ApiError("", kind)), false);
});

test("another question after an answer keeps the review, on both pages", () => {
  const again = result({ clarifying_question: "Материал?", needs_review: false });
  const row = newRow(again, { clarified: true });
  assert.equal(row.state, "check");
  assert.equal(checkReason(row), "Материал?");
  assert.equal(badgeInfo(again, true).ready, false);
  assert.equal(newRow(result(), { clarified: true }).state, "ready");
});

test("previous and updated code labels", () => {
  assert.deepEqual(codeLabel(result(), "610910", "61091000"), { code: "6109.10.00", name: "Хөвөн" });
  assert.deepEqual(codeLabel(result(), "620520", null), { code: "6205.20", name: "Shirts" });
});
