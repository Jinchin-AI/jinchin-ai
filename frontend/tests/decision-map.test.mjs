// The decision map: candidates grouped chapter > heading > code, with the picks marked. Run: npm test.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

registerHooks({
  resolve: (spec, ctx, next) =>
    next(ctx.parentURL?.includes("/src/") && !ctx.parentURL.includes("/node_modules/") && /^\.\.?\//.test(spec) && !/\.\w+$/.test(spec) ? `${spec}.ts` : spec, ctx),
});
const { buildMap } = await import("../src/lib/decision-map.ts");

const cand = (rank, hs6, similarity, mn) => ({
  rank,
  hs6,
  similarity,
  text: `Chapter ${hs6.slice(0, 2)} > Heading ${hs6.slice(0, 4)} > Leaf ${hs6}`,
  ...(mn ? { text_mn: mn } : {}),
});
const result = {
  code: "611012",
  code_text: "x",
  search_top: "611019",
  notes_used: [{ chapter: "61", excerpt: "…" }, { chapter: 51, excerpt: "…" }],
  candidates: [
    cand(1, "611019", 0.86),
    cand(2, "611012", 0.84, "Сүлжмэл хувцас > Свитер > Кашмир"),
    cand(3, "510211", 0.71),
    cand(4, "611030", 0.69),
    cand(5, "620520", 0.5),
  ],
};

test("groups by chapter and heading, chosen path first, best match first inside", () => {
  const m = buildMap(result, "611012");
  assert.deepEqual(m.chapters.map((c) => c.code), ["61", "51", "62"]);
  const ch61 = m.chapters[0];
  assert.ok(ch61.hasChosen && ch61.notesRead);
  assert.equal(ch61.headings[0].code, "6110");
  assert.deepEqual(ch61.headings[0].leaves.map((l) => l.hs6), ["611019", "611012", "611030"]);
  assert.equal(ch61.headings[0].leaves[1].label, "Кашмир");
  assert.ok(m.chapters[1].notesRead, "chapter given as a number still counts");
  assert.ok(!m.chapters[2].notesRead);
});

test("marks the AI's pick and the model's own first pick", () => {
  const m = buildMap(result, "611012");
  const leaves = m.chapters.flatMap((c) => c.headings.flatMap((h) => h.leaves));
  assert.deepEqual(leaves.filter((l) => l.chosen).map((l) => l.hs6), ["611012"]);
  assert.deepEqual(leaves.filter((l) => l.modelTop).map((l) => l.hs6), ["611019"]);
  assert.equal(m.agreed, false);
  assert.equal(buildMap(result, "611019").agreed, true);
  assert.equal(m.offered, 5);
});

test("a code outside the model's list is added and flagged", () => {
  const m = buildMap(result, "610910");
  assert.equal(m.outside, true);
  const leaf = m.chapters[0].headings[0].leaves[0];
  assert.equal(leaf.hs6, "610910");
  assert.equal(leaf.similarity, null);
  assert.equal(m.chapters[0].code, "61");
});

test("without search_top the model's first pick is rank 1", () => {
  const m = buildMap({ ...result, search_top: undefined }, "611019");
  assert.equal(m.modelTop, "611019");
});
