// 8-digit codes picked from the year, engine size, octane, strength or season in the line (src/lib/details.ts). Run: npm test.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { test } from "node:test";

registerHooks({
  resolve: (spec, ctx, next) => next(ctx.parentURL?.includes("/src/") && !ctx.parentURL.includes("/node_modules/") && /^\.\.?\//.test(spec) && !/\.\w+$/.test(spec) ? `${spec}.ts` : spec, ctx),
});
const { narrowNats, natFromDetails } = await import("../src/lib/details.ts");
const { nationalCodes } = await import("../src/lib/api.ts");

// The real tariff, as the backend sends it.
const META = JSON.parse(readFileSync(new URL("../../outputs/gaali_btkus_meta.json", import.meta.url), "utf8"));
const nats = (hs6) => nationalCodes(META[hs6].nat);
const NOW = new Date(2026, 11, 20);
const pick = (text, hs6) => natFromDetails(text, nats(hs6), NOW);

for (const [text, hs6, code, facts] of [
  ["Toyota Land Cruiser Prado 2.8L diesel passenger car, 2022", "870333", "87033312", ["2022 он", "2.8 л"]],
  ["Toyota Land Cruiser Prado 2755cc diesel, 2022 он", "870333", "87033312", ["2022 он", "2755 см³"]],
  ["Lexus LX570 5.7L petrol 2015", "870324", "87032464", null],
  ["Land Cruiser 200, 4.5 литр дизель, 2019 оны", "870333", "87033323", null],
  ["Hyundai Sonata 2.0 gasoline, 2025", "870323", "87032334", null],
  ["Toyota Prius hybrid 1.8L, 2014", "870340", "87034024", null],
  ["Mazda CX-5 2.5L, MY2021", "870323", "87032335", null],
  ["Toyota Aqua 1,5 л хайбрид 2017 он", "870340", "87034013", null],
  ["Nissan Leaf electric car 2020", "870380", "87038020", ["2020 он"]],
  ["Next year's model 2.8L diesel 2027", "870333", "87033311", null],
  ["Unleaded gasoline RON 92, bulk", "271012", "27101214", ["октан 92"]],
  ["Автобензин АИ-95", "271012", "27101215", null],
  ["Gasoline A-80", "271012", "27101213", null],
  ["Бензин 98 октан", "271012", "27101215", null],
  ["Winter diesel fuel", "271019", "27101921", ["өвлийн"]],
  ["Дизель түлш, зуны", "271019", "27101922", null],
  ["Red wine, 13% vol, 750 ml", "220421", "22042110", ["13%"]],
  ["Scotch whisky 40% alc", "220830", "22083068", null],
  ["Виски, хатуулаг 38%", "220830", "22083067", null],
  ["Whisky 37.5%", "220830", "22083066", null],
  ["Apple cider 4.5% vol", "220600", "22060015", null],
])
  test(`${text} -> ${code}`, () => {
    const got = pick(text, hs6);
    assert.equal(got?.code, code);
    if (facts) assert.deepEqual(got.facts, facts);
  });

for (const [text, hs6, why] of [
  ["Toyota Land Cruiser Prado diesel, 2022", "870333", "no engine size"],
  ["Toyota Land Cruiser Prado 2.8L diesel", "870333", "no year"],
  ["Land Cruiser 2.8L diesel, 2019-2022", "870333", "two years"],
  ["Diesel car 2.8L or 4.5L, 2022", "870333", "two engine sizes"],
  ["Diesel car, 2022 kg", "870333", "a weight, not a year"],
  ["Unleaded gasoline", "271012", "no octane"],
  ["Diesel fuel", "271019", "no season"],
  ["Whisky", "220830", "no strength"],
  ["Ambulance 2.8L diesel", "870333", "the ambulance code has no such condition"],
  ["Beef, frozen", "020230", "words, not numbers"],
])
  test(`${text}: not picked (${why})`, () => assert.equal(pick(text, hs6), null));

test("a stated detail shortens the list, and what is missing is named", () => {
  const { fits, missing } = narrowNats("Toyota Prado diesel, 2022", nats("870333"), NOW);
  assert.deepEqual(fits.map((n) => n.code), ["87033312", "87033319", "87033322", "87033329", "87033362", "87033369"]);
  assert.deepEqual(missing, ["хөдөлгүүрийн багтаамж"]);
  assert.deepEqual(narrowNats("Car", nats("870333"), NOW).missing, ["үйлдвэрлэсэн он", "хөдөлгүүрийн багтаамж"]);
  assert.equal(narrowNats("Beef", nats("020230"), NOW).fits.length, nats("020230").length);
});

test("every car code can be reached from its own year and engine size", () => {
  let cars = 0;
  // Not 8703.90: there the fuel also decides, and it is written in words.
  for (const hs6 of Object.keys(META).filter((h) => /^8703[2-8]/.test(h)))
    for (const n of nats(hs6)) {
      const age = n.mn.match(/хугацаа нь (\d+)/)?.[1];
      if (age === undefined) continue;
      const cc = n.mn.match(/багтаамж нь (\d+)(?:\s*см3 ба түүнээс доош)?/);
      const size = cc ? `${cc[0].includes("доош") ? cc[1] : Number(cc[1]) + 10} cc` : "";
      assert.equal(pick(`Car, ${size}, ${2026 - Number(age)}`, hs6)?.code, n.code, `${n.code} ${n.mn}`);
      cars++;
    }
  assert.ok(cars > 120, `${cars} codes`);
});
