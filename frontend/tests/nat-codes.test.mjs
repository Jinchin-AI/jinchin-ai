// The site's own list of 8-digit codes must stay the one the AI searches. Run: npm test.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
const { natFor, natsOf } = await import("../src/lib/server/nat-codes.ts");

test("the list equals the tariff data; if not, run: python -m training.nat_codes", () => {
  const meta = JSON.parse(readFileSync(new URL("../../outputs/gaali_btkus_meta.json", import.meta.url), "utf8"));
  for (const [hs6, v] of Object.entries(meta)) {
    assert.deepEqual(natsOf(hs6), v.nat.map((n) => n.code).filter((c) => c.length === 8).sort(), hs6);
  }
});

test("a code is kept only when it is real; the only one there is needs no choosing", () => {
  assert.equal(natFor("610910", null), "61091000");
  assert.equal(natFor("610990", null), null);
  assert.equal(natFor("610990", "61099010"), "61099010");
  assert.equal(natFor("610990", "61091000"), null);
  assert.deepEqual(natsOf("constructor"), []);
});
