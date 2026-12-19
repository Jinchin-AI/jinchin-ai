// Accuracy on products with known codes, measured with the website's own rules (src/lib/rows.ts).
//
//   npm run eval -- ../outputs/gaali_mn_test.csv --limit 100
//
// The CSV needs `description` and an 8-digit code: expected_8digit, hs8, nat_code or chosen_btkus8. With only a 6-digit
// code (hs6, chosen_btkus6) the 8-digit rate is left out. "Түүх" → "CSV татах" also works: approved rows are used.
//
// Options: --api URL (http://localhost:8000), --limit N (evenly spread), --name TEXT, --save (show it on the site), --yes
// Replies are kept in ../runs/eval, so running again costs nothing until the agent's prompt changes.
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

registerHooks({
  resolve: (spec, ctx, next) => next(ctx.parentURL?.includes("/src/") && !ctx.parentURL.includes("/node_modules/") && /^\.\.?\//.test(spec) && !/\.\w+$/.test(spec) ? `${spec}.ts` : spec, ctx),
});
const { classifyResults } = await import("../src/lib/api.ts");
const { newRow } = await import("../src/lib/rows.ts");
const { parseDelimited } = await import("../src/lib/spreadsheet.ts");

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const RUNS = join(ROOT, "runs", "eval");
const SAVED = fileURLToPath(new URL("../src/lib/eval-results.json", import.meta.url));
const CHUNK = 10;
const AT_ONCE = 2;
const COST_PER_LINE = 0.0025; // USD, Gemini 3.8 Flash, 2026-12
const ASK_ABOVE = 100; // lines

export const EXPECTED_8 = ["expected_8digit", "hs8", "nat_code", "chosen_btkus8"];
export const EXPECTED_6 = ["expected_6digit", "hs6", "chosen_btkus6"];
const code = (v) => (v ?? "").replace(/\D/g, "");

/** Products with a known code. Rows still waiting for a decision in a history file are left out. */
export function readItems(csv) {
  const [head, ...rows] = parseDelimited(csv.replace(/^\uFEFF/, ""), ",").filter((r) => r.some(Boolean));
  const at = (names) => names.map((n) => head.indexOf(n)).find((i) => i >= 0) ?? -1;
  const [text, want8, want6, status] = [at(["description"]), at(EXPECTED_8), at(EXPECTED_6), at(["status"])];
  if (text < 0 || (want8 < 0 && want6 < 0)) throw new Error(`The CSV needs "description" and one of: ${[...EXPECTED_8, ...EXPECTED_6].join(", ")}`);
  const seen = new Set();
  return rows.flatMap((r) => {
    const eight = code(r[want8]);
    const item = { description: r[text], expected8: eight.length === 8 ? eight : null, expected6: (eight.length === 8 ? eight : code(r[want6])).slice(0, 6) };
    const key = `${item.description}|${item.expected6}`;
    if (!item.description || item.expected6.length !== 6 || seen.has(key) || (status >= 0 && r[status] === "review")) return [];
    seen.add(key);
    return [item];
  });
}

/** What a user would have seen for these products. */
export function score(items, results) {
  const rows = items.map((item, i) => {
    const row = newRow(results[i]);
    return { ...item, row, right6: row.code === item.expected6, right8: item.expected8 === null ? null : row.nat === item.expected8 };
  });
  const with8 = rows.filter((r) => r.expected8 !== null);
  const ready = rows.filter((r) => r.row.state === "ready");
  const count = (list, f) => list.filter(f).length;
  return {
    rows,
    summary: {
      n: rows.length,
      right6: count(rows, (r) => r.right6),
      n8: with8.length,
      right8: count(with8, (r) => r.right8),
      ready: ready.length,
      readyRight6: count(ready, (r) => r.right6),
      readyN8: count(ready, (r) => r.expected8 !== null),
      readyRight8: count(ready, (r) => r.right8),
      asked: count(rows, (r) => !!r.row.result.clarifying_question),
      searchOnly: count(rows, (r) => r.row.result.decided_by !== "agent"),
    },
  };
}

const share = (a, b) => (b ? `${((100 * a) / b).toFixed(1)}% (${a}/${b})` : "—");

async function health(api) {
  const res = await fetch(`${api}/health`).catch(() => null);
  if (!res?.ok) throw new Error(`No backend at ${api}. Start it: uvicorn app:app (in backend/).`);
  return res.json();
}

async function main() {
  const { values: o, positionals } = parseArgs({
    allowPositionals: true,
    options: { api: { type: "string", default: "http://localhost:8000" }, limit: { type: "string" }, name: { type: "string" }, save: { type: "boolean" }, yes: { type: "boolean" } },
  });
  const file = positionals[0];
  if (!file) throw new Error("Usage: npm run eval -- products.csv [--limit 100] [--save]");
  const name = o.name ?? basename(file).replace(/\.csv$/i, "");
  let items = readItems(readFileSync(file, "utf8"));
  const limit = Number(o.limit) || items.length;
  if (limit < items.length) items = Array.from({ length: limit }, (_, i) => items[Math.floor((i * items.length) / limit)]);

  const info = await health(o.api);
  const version = info.prompt_version ?? "old";
  mkdirSync(RUNS, { recursive: true });
  const cacheFile = join(RUNS, `replies-${version}.jsonl`);
  const cache = new Map(
    existsSync(cacheFile) ? readFileSync(cacheFile, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)).map((r) => [r.description, r]) : [],
  );
  const todo = items.filter((x) => !cache.has(x.description));
  console.log(`${name}: ${items.length} products, ${todo.length} to classify (about $${(todo.length * COST_PER_LINE).toFixed(2)}), ${info.agent ?? "search only"}, ${version}`);
  if (todo.length > ASK_ABOVE && !o.yes) throw new Error(`More than ${ASK_ABOVE} paid lines. Add --yes to run them, or --limit ${ASK_ABOVE}.`);

  const started = Date.now();
  const chunks = Array.from({ length: Math.ceil(todo.length / CHUNK) }, (_, i) => todo.slice(i * CHUNK, (i + 1) * CHUNK));
  const worker = async () => {
    for (let part = chunks.shift(); part; part = chunks.shift()) {
      const res = await fetch(`${o.api}/classify`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items: part.map((x) => x.description), k: 15 }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status} from the backend`);
      for (const r of (await res.json()).results) {
        // A line Gemini failed on is not an answer: it is tried again next time.
        if (r.decided_by === "agent" || !info.agent) appendFileSync(cacheFile, `${JSON.stringify(r)}\n`);
        cache.set(r.description, r);
      }
      process.stdout.write(".");
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, worker));
  const seconds = Math.round((Date.now() - started) / 1000);

  const { rows, summary: s } = score(items, classifyResults(items.map((x) => cache.get(x.description))));
  console.log(`${todo.length ? `\nclassified in ${seconds} s` : ""}
  8-digit code right       ${share(s.right8, s.n8)}
  6-digit code right       ${share(s.right6, s.n)}
  «Бэлэн»                  ${share(s.ready, s.n)}
    of those, 8-digit right  ${share(s.readyRight8, s.readyN8)}
    of those, 6-digit right  ${share(s.readyRight6, s.ready)}
  «Шалгах»                 ${share(s.n - s.ready, s.n)}, asked a question ${s.asked}${s.searchOnly ? `\n  Gemini failed on ${s.searchOnly}` : ""}`);
  const wrong = rows.filter((r) => r.row.state === "ready" && !(r.right8 ?? r.right6));
  if (wrong.length) console.log(`\n«Бэлэн» but wrong:\n${wrong.map((r) => `  ${r.expected8 ?? r.expected6} ≠ ${r.row.nat}  ${r.description.slice(0, 90)}`).join("\n")}`);

  const cell = (v) => `"${String(v ?? "").replaceAll('"', '""')}"`;
  const out = join(RUNS, `${name.replace(/[^\p{L}\d]+/gu, "-")}.csv`);
  writeFileSync(
    out,
    "\uFEFFdescription,expected,got,state,right_6,right_8,confidence,reason\n" +
      rows.map((r) => [r.description, r.expected8 ?? r.expected6, r.row.nat ?? r.row.code, r.row.state, r.right6, r.right8, r.row.result.confidence, r.row.result.reason].map(cell).join(",")).join("\n"),
  );
  console.log(`\nEvery product: ${out}`);

  if (o.save) {
    const all = existsSync(SAVED) ? JSON.parse(readFileSync(SAVED, "utf8")) : [];
    const { n, right6, n8, right8, ready, readyRight6, readyN8, readyRight8 } = s;
    const entry = { name, date: new Date().toLocaleDateString("sv"), model: info.agent ?? null, prompt: version, n, right6, n8, right8, ready, readyRight6, readyN8, readyRight8 };
    writeFileSync(SAVED, `${JSON.stringify([...all.filter((x) => x.name !== name), entry], null, 2)}\n`);
    console.log("Saved for the website: src/lib/eval-results.json");
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url))
  main().catch((e) => {
    console.error(`\n${e.message}`);
    process.exitCode = 1;
  });
