// When an invoice row may be "Бэлэн" without the clerk (src/lib/rows.ts). Run: npm test (Node 22.18+).
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

// The app imports "./border" without an extension; Node needs the ".ts".
registerHooks({
  resolve: (spec, ctx, next) => next(ctx.parentURL?.includes("/src/") && !ctx.parentURL.includes("/node_modules/") && /^\.\.?\//.test(spec) && !/\.\w+$/.test(spec) ? `${spec}.ts` : spec, ctx),
});
const { checkReason, choices, confirmRow, natOf, natsFor, needsNat, newRow, pickCode, pickNat } = await import("../src/lib/rows.ts");
const { isNatOf, supplierHs6 } = await import("../src/lib/hs.ts");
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
  ["no national code", { natCount: 0 }, {}],
])
  test(`${name}: check, even when the item was approved before`, () => {
    assert.equal(newRow(result(over), opts).state, "check");
    const row = newRow(result(over), { ...opts, memory: approved(CODE) });
    assert.equal(row.state, "check");
    assert.equal(row.memory.code, CODE, "the past approval stays on the row as a recommendation");
    assert.equal(row.fromMemory, false);
    assert.notEqual(checkReason(row), "");
  });

// Several 8-digit codes, named as gaali.mn names them.
const CAR = "870332";
const carNat = (n, age) => ({ ...nat(`${CAR}${n}0`), mn: `Суудлын автомашин (үйлдвэрлэгдсэн оноос хойших хугацаа нь ${age} жил)` });
const car = (description, over = {}) => {
  const nat_codes = [carNat(1, "0-3"), carNat(2, "4-6"), carNat(6, "7-9"), carNat(7, "10 ба түүнээс дээш")];
  return { ...result(), description, code: CAR, nat_codes, search_top: CAR, candidates: [{ rank: 1, hs6: CAR, text: "Cars", nat_codes, similarity: 0.9 }], ...over };
};
const THIS_YEAR = new Date().getFullYear();

test("the year in the line picks the 8-digit code, and the row can be ready", () => {
  const row = newRow(car(`Diesel car 2.2L, ${THIS_YEAR - 5}`));
  assert.equal(row.nat, `${CAR}20`);
  assert.equal(row.natBy, `${THIS_YEAR - 5} он`);
  assert.equal(row.state, "ready");
  assert.equal(pickNat(row, `${CAR}60`).natBy, null, "the clerk's own pick replaces it");
});

test("without the year the clerk picks, and is told what decides", () => {
  const row = newRow(car("Diesel car 2.2L"));
  assert.equal(row.nat, null);
  assert.equal(row.state, "check");
  assert.match(checkReason(row), /үйлдвэрлэсэн он/);
});

test("the agent's own pick counts only with the words it rests on, and never against a number in the line", () => {
  const words = { description: "Мах, хөлдөөсөн, сарлагийн", natCount: 2 };
  const picked = (over) => newRow(result({ ...words, nat_code: `${CODE}11`, nat_basis: "сарлагийн", ...over }));
  assert.equal(picked().nat, `${CODE}11`);
  assert.equal(picked().natBy, "сарлагийн");
  assert.equal(picked().state, "ready");
  assert.equal(picked({ nat_basis: null }).nat, null);
  assert.equal(picked({ nat_code: "99999999" }).nat, null);
  assert.equal(newRow(car(`Car, ${THIS_YEAR - 5}`, { nat_code: `${CAR}10`, nat_basis: "Car" })).nat, `${CAR}20`);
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
                    natCount !== 1 || memory?.code === OTHER || supplierHs === OTHER;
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
  ["sure and clean", {}, "Бэлэн", /Эргэлзээтэй зүйл илрээгүй/],
  ["needs_review with high confidence", { needs_review: true }, "Шалгах", /тэмдэглэсэн/],
  ["null confidence", { confidence: null }, "Шалгах", /итгэлийн түвшингээ өгөөгүй/],
  ["low confidence", { confidence: 0.5, needs_review: true }, "Шалгах", /70%-иас бага/],
  ["question", { confidence: 0.55, needs_review: true, clarifying_question: "Сүлжмэл үү?" }, "Шалгах", /асуултад/],
  ["Gemini unavailable", { decided_by: "retrieval", confidence: null, needs_review: true }, "Шалгах", /AI ажиллаагүй/],
  ["several national codes", { natCount: 2 }, "Шалгах", /8 оронтой хэд хэдэн код/],
  ["no national code", { natCount: 0 }, "Шалгах", /олдсонгүй/],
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

// --- 8-digit codes ---

test("one valid 8-digit code is selected automatically", () => {
  assert.equal(newRow(result()).nat, `${CODE}10`);
});

test("7-digit headings and codes of another 6-digit code are never offered", () => {
  const mixed = [nat(`${CODE}1`), nat(`${OTHER}10`), nat(`${CODE}100`), nat(`${CODE}1x`), nat(`${CODE}10`)];
  const r = result();
  r.candidates[0].nat_codes = mixed;
  assert.deepEqual(natsFor(r, CODE).map((n) => n.code), [`${CODE}10`]);
  assert.equal(newRow(r).nat, `${CODE}10`);
  r.candidates[0].nat_codes = mixed.slice(0, 4);
  const row = newRow(r);
  assert.deepEqual([row.nat, row.state, needsNat(row)], [null, "check", true]);
});

test("the clerk cannot approve a row without an 8-digit code", () => {
  for (const natCount of [0, 2]) {
    const row = newRow(result({ natCount }));
    assert.equal(confirmRow(row).state, "check");
    // A leftover code from another 6-digit code does not count.
    assert.equal(confirmRow({ ...row, nat: `${OTHER}10` }).state, "check");
  }
  assert.equal(confirmRow(newRow(result({ confidence: 0.5 }))).state, "ready");
});

test("picking an 8-digit code: only one from the list is accepted", () => {
  const row = newRow(result({ natCount: 2 }));
  for (const bad of [`${CODE}1`, `${OTHER}10`, `${CODE}99`, ""]) assert.equal(pickNat(row, bad), row);
  const picked = pickNat(row, `${CODE}11`);
  assert.deepEqual([picked.nat, picked.state], [`${CODE}11`, "ready"]);
  assert.equal(pickNat({ ...row, state: "senior" }, `${CODE}11`).state, "senior");
});

test("changing the 6-digit code drops the old 8-digit code", () => {
  const picked = pickNat(newRow(result({ natCount: 2 })), `${CODE}11`);
  const moved = pickCode(picked, OTHER);
  assert.deepEqual([moved.nat, moved.state], [`${OTHER}10`, "ready"]);
  const back = pickCode(moved, CODE);
  assert.deepEqual([back.nat, back.state], [null, "check"]);
  const r = result();
  r.candidates[1].nat_codes = [];
  assert.deepEqual([pickCode(newRow(r), OTHER).nat, pickCode(newRow(r), OTHER).state], [null, "check"]);
});

test("badge: picking one of several 8-digit codes clears that warning only", () => {
  assert.equal(badgeInfo(result({ natCount: 2 }), false, `${CODE}11`).ready, true);
  assert.equal(badgeInfo(result({ natCount: 2 }), false, `${OTHER}10`).ready, false);
  assert.equal(badgeInfo(result({ natCount: 2, confidence: 0.5 }), false, `${CODE}11`).ready, false);
});

test("leading zeros are kept", () => {
  assert.equal(isNatOf("09012100", "090121"), true);
  assert.equal(isNatOf("9012100", "090121"), false);
  const r = result({ code: "090121", candidates: [{ rank: 1, hs6: "090121", text: "Coffee", nat_codes: [nat("09012100")], similarity: 1 }] });
  assert.equal(natOf(r, "090121"), "09012100");
  assert.equal(newRow(r).nat, "09012100");
});

for (const [cell, want] of [
  ["0901.21.00", "090121"], ["09012100", "090121"], ["9012100", "090121"], ["90121", "090121"], ["901.21", "090121"],
  ["901210000", "090121"], ["610910", "610910"], ["6109.10.00", "610910"], ["6109100000", "610910"], ["0205001", "020500"],
  ["6109.1", null], ["6109", null], ["", null],
])
  test(`supplier code "${cell}" reads as ${want}`, () => assert.equal(supplierHs6(cell), want));

test("Excel: a missing 8-digit code is marked, and leading zeros stay", async () => {
  const { buildWorkbook } = await import("../src/lib/declaration.ts");
  const coffee = result({ code: "090121", candidates: [{ rank: 1, hs6: "090121", text: "Coffee", nat_codes: [nat("09012100")], similarity: 1 }] });
  const rows = [newRow(coffee), newRow(result({ natCount: 2 })), newRow(result({ natCount: 0 }))];
  const { blob } = await buildWorkbook({ fileName: "test", file: null, rows: [["a"]] }, rows);
  const { default: ExcelJS } = await import("exceljs");
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await blob.arrayBuffer());
  const ws = wb.getWorksheet("Мэдүүлэг");
  const cells = (n) => ws.getRow(n).values;
  assert.deepEqual([2, 3, 4].map((n) => cells(n)[4]), ["09012100", `${CODE} (дутуу)`, `${CODE} (дутуу)`]);
  assert.deepEqual([2, 3, 4].map((n) => cells(n).includes("Бэлэн")), [true, false, false]);
});
