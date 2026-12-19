// An unfinished invoice must not look finished (src/lib/batch.ts). Run: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";
import { appendRows, batchOf } from "../src/lib/batch.ts";

test("7 uploaded, 6 classified: not complete, 1 left", () => {
  assert.deepEqual(batchOf(7, 6), { total: 7, done: 6, left: 1, complete: false });
});
test("complete only when every product is classified", () => {
  assert.equal(batchOf(7, 7).complete, true);
  assert.equal(batchOf(7, 0).complete, false);
  assert.equal(batchOf(0, 0).complete, false);
});

const toRow = (r, i) => `${i}:${r}`;
test("results that arrive in chunks are added once", () => {
  const first = appendRows([], ["a", "b"], 0, toRow);
  assert.deepEqual(appendRows(first, ["a", "b", "c"], 0, toRow), ["0:a", "1:b", "2:c"]);
});
test("a retry adds only the missing products, at their own position, and keeps edits", () => {
  const kept = ["0:edited", "1:b"];
  const one = appendRows(kept, ["c"], 2, toRow);
  assert.deepEqual(one, ["0:edited", "1:b", "2:c"]);
  assert.deepEqual(appendRows(one, ["c", "d"], 2, toRow), ["0:edited", "1:b", "2:c", "3:d"]);
  assert.deepEqual(appendRows(kept, [], 2, toRow), kept);
});
