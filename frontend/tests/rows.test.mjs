// When an invoice row may be "Бэлэн" without the clerk (src/lib/rows.ts). Run: npm test (Node 22.18+).
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

// The app imports "./border" without an extension; Node needs the ".ts".
registerHooks({
  resolve: (spec, ctx, next) => next(/^\.\.?\//.test(spec) && !/\.\w+$/.test(spec) ? `${spec}.ts` : spec, ctx),
});
const { checkReason, choices, needsNat, newRow } = await import("../src/lib/rows.ts");
const { badgeInfo } = await import("../src/lib/confidence.ts");

const CODE = "610910";
const OTHER = "620520";
const nat = (code) => ({
  code, mn: code, en: code, tax_types: [], pref_countries: [], measure: null, gaali_id: null,
  lab_required: false, gs_required: false, gs_license: false,
});
const nats = (n) => Array.from({ length: n }, (_, i) => nat(`${CODE}1${i}`));

function result({ natCount = 1, ...over } = {}) {
  const nat_codes = nats(natCount);
  return {
    description: "cotton t-shirt", code: CODE, code_text: "T-shirts", nat_codes, reason: "", gir_rule: "GIR 1",
    confidence: 0.95, needs_review: false, decided_by: "agent", search_top: CODE, clarifying_question: null,
    candidates: [
      { rank: 1, hs6: CODE, text: "T-shirts", nat_codes, similarity: 0.9 },
      { rank: 2, hs6: OTHER, text: "Shirts", nat_codes: [nat(`${OTHER}10`)], similarity: 0.8 },
    ],
    ...over,
  };
}
const approved = (code, similar = false) => ({ code, description: "cotton t-shirt", similar });

test("high confidence, no warnings: ready", () => {
  assert.equal(newRow(result()).state, "ready");
});

for (const [name, over, opts] of [
  ["low confidence", { confidence: 0.5 }, {}],
  ["no confidence", { confidence: null }, {}],
  ["needs_review", { needs_review: true }, {}],
  ["clarification question", { clarifying_question: "Сүлжмэл үү?" }, {}],
  ["Gemini unavailable", { decided_by: "retrieval", confidence: null, needs_review: true }, {}],
  ["search-only result with no other warning", { decided_by: "retrieval" }, {}],
  ["conflicting supplier code", {}, { supplierHs: OTHER }],
  ["several national codes", { natCount: 2 }, {}],
])
  test(`${name}: check, even when the item was approved before`, () => {
    assert.equal(newRow(result(over), opts).state, "check");
    const row = newRow(result(over), { ...opts, memory: approved(CODE) });
    assert.equal(row.state, "check");
    assert.equal(row.memory.code, CODE, "the past approval stays on the row as a recommendation");
    assert.equal(row.fromMemory, false);
    assert.notEqual(checkReason(row), "");
  });

test("a past approval with another code is offered, not applied", () => {
  const row = newRow(result(), { memory: approved(OTHER) });
  assert.equal(row.state, "check");
  assert.equal(row.code, CODE);
  assert.deepEqual(choices(row).map((c) => c.code), [CODE, OTHER]);
});

test("a conflicting supplier code is offered next to an approved code", () => {
  const row = newRow(result(), { memory: approved(CODE), supplierHs: OTHER });
  assert.deepEqual(choices(row).map((c) => c.code), [CODE, OTHER]);
});

test("several national codes must be picked before approval", () => {
  const row = newRow(result({ natCount: 2 }), { memory: approved(CODE) });
  assert.equal(needsNat(row), true);
  assert.equal(needsNat({ ...row, nat: `${CODE}10` }), false);
});

test("every combination: any warning means check", () => {
  let n = 0;
  for (const decided_by of ["agent", "retrieval"])
    for (const needs_review of [false, true])
      for (const clarifying_question of [null, "Сүлжмэл үү?"])
        for (const confidence of [null, 0.5, 0.69, 0.7, 0.85, 0.95])
          for (const natCount of [0, 1, 2])
            for (const memory of [null, approved(CODE), approved(OTHER), approved(CODE, true), approved(OTHER, true)])
              for (const supplierHs of [null, CODE, OTHER])
                for (const clarified of [false, true]) {
                  n++;
                  const row = newRow(
                    result({ decided_by, needs_review, clarifying_question, confidence, natCount }),
                    { memory, supplierHs, clarified },
                  );
                  const warning =
                    decided_by !== "agent" || needs_review || !!clarifying_question || (confidence ?? 0) < 0.7 ||
                    natCount > 1 || memory?.code === OTHER || supplierHs === OTHER;
                  // Between 0.7 and 0.9 an English item also needs a second source that agrees.
                  const backed = confidence >= 0.9 || clarified || !!memory || !!supplierHs;
                  const want = !warning && backed ? "ready" : "check";
                  const label = JSON.stringify({ decided_by, needs_review, clarifying_question, confidence, natCount, memory, supplierHs, clarified });
                  assert.equal(row.state, want, label);
                  assert.equal(row.code, CODE, label);
                }
  assert.equal(n, 4320);
});

for (const [name, over, label, why] of [
  ["sure and clean", {}, "Бэлэн", /Анхааруулга алга/],
  ["needs_review with high confidence", { needs_review: true }, "Шалгах", /тэмдэглэсэн/],
  ["null confidence", { confidence: null }, "Шалгах", /тооцоогдоогүй/],
  ["low confidence", { confidence: 0.5, needs_review: true }, "Шалгах", /70%-иас бага/],
  ["question", { confidence: 0.55, needs_review: true, clarifying_question: "Сүлжмэл үү?" }, "Шалгах", /асуултад/],
  ["Gemini unavailable", { decided_by: "retrieval", confidence: null, needs_review: true }, "Шалгах", /AI ажиллаагүй/],
  ["several national codes", { natCount: 2 }, "Шалгах", /дэд код/],
  ["medium confidence", { confidence: 0.75 }, "Шалгах", /хүрэлцэхгүй/],
])
  test(`badge: ${name}`, () => {
    const b = badgeInfo(result(over));
    assert.equal(b.label, label);
    assert.equal(b.ready, label === "Бэлэн");
    assert.match(b.why, why);
    assert.doesNotMatch(b.confidence, /NaN|null| 0%/);
  });

test("badge: an answered question is ready, the same as on an invoice", () => {
  assert.equal(badgeInfo(result({ confidence: 0.75 }), true).ready, true);
});
