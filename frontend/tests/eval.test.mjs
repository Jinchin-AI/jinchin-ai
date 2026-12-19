// What the accuracy script counts (scripts/eval.mjs). Run: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";
import { readItems, score } from "../scripts/eval.mjs";

test("reads a list with 8-digit codes", () => {
  assert.deepEqual(readItems('\uFEFFdescription,expected_8digit\n"Shirt, cotton",6105.10.00\nBeer,22030000\n\nNo code,\nBeer,22030000\n'), [
    { description: "Shirt, cotton", expected8: "61051000", expected6: "610510" },
    { description: "Beer", expected8: "22030000", expected6: "220300" },
  ]);
});

test("reads the history download: only decided rows, 6 digits when the 8-digit code is missing", () => {
  const csv = `created_at,description,chosen_btkus8,chosen_btkus6,ai_btkus6,changed,status,note
1,Coffee,"=""09012100""","=""090121""","=""090121""",no,accepted,""
2,Tea,"","=""090240""","=""090240""",no,resolved,""
3,Waiting,"","=""090240""","=""090240""",no,review,""`;
  assert.deepEqual(readItems(csv).map((x) => [x.description, x.expected8, x.expected6]), [["Coffee", "09012100", "090121"], ["Tea", null, "090240"]]);
});

test("a list without codes is refused", () => assert.throws(() => readItems("description,qty\nBeer,5"), /expected_8digit/));

const nat = (code) => ({ code, mn: code, en: code, tax_types: [], pref_countries: [], measure: null, gaali_id: null, lab_required: false, gs_required: false, gs_license: false });
const result = (code, nats, over = {}) => ({
  description: code, code, code_text: "", nat_codes: nats.map(nat), reason: "", gir_rule: null, confidence: 0.95, needs_review: false, decided_by: "agent", search_top: code,
  candidates: [{ rank: 1, hs6: code, text: "", nat_codes: nats.map(nat), similarity: 0.9 }], ...over,
});

test("counts what the user would see", () => {
  const items = [
    { description: "a", expected8: "61051000", expected6: "610510" }, // right and ready
    { description: "b", expected8: "61051000", expected6: "610510" }, // wrong and ready
    { description: "c", expected8: "02023010", expected6: "020230" }, // right 6 digits, the clerk picks the rest
    { description: "d", expected8: null, expected6: "610510" }, // only 6 digits known, the AI asked
  ];
  const { summary } = score(items, [
    result("610510", ["61051000"]),
    result("620520", ["62052000"]),
    result("020230", ["02023010", "02023020"]),
    result("610510", ["61051000"], { clarifying_question: "Сүлжмэл үү?", needs_review: true, confidence: 0.5 }),
  ]);
  assert.deepEqual(summary, { n: 4, right6: 3, n8: 3, right8: 1, ready: 2, readyRight6: 1, readyN8: 2, readyRight8: 1, asked: 1, searchOnly: 0 });
});
