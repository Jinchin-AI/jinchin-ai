// A database file made by either line of work before they were joined opens and ends up with everything.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

const DB = new URL("../src/lib/server/db.ts", import.meta.url);
/** The steps as written in db.ts. */
const steps = (() => {
  const src = readFileSync(DB, "utf8");
  const clients = src.match(/const CLIENTS = `([^`]*)`/)[1];
  const list = src.slice(src.indexOf("const MIGRATIONS = ["), src.indexOf("\n];", src.indexOf("const MIGRATIONS = [")));
  return { clients, all: [...list.matchAll(/^ {2}(?:`([^`]*)`|"([^"]*)"),$/gm)].map((m) => m[1] ?? m[2]) };
})();
const file = () => join(mkdtempSync(join(tmpdir(), "jinchin-")), "t.db");
const open = (path) => execFileSync(process.execPath, ["--input-type=module", "-e", `const { getDb } = await import(${JSON.stringify(DB.href)}); getDb().prepare("SELECT 1").get();`], { env: { ...process.env, JINCHIN_DB: path }, stdio: "pipe" });
const shape = (path) => {
  const d = new DatabaseSync(path);
  const tables = d.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map((t) => t.name);
  const out = Object.fromEntries(tables.map((t) => [t, d.prepare(`SELECT name FROM pragma_table_info('${t}') ORDER BY name`).all().map((c) => c.name).join()]));
  d.close();
  return out;
};
function made(sql, version) {
  const path = file();
  const d = new DatabaseSync(path);
  d.exec("CREATE TABLE schema_version (v INTEGER NOT NULL)");
  for (const s of sql) d.exec(s);
  d.prepare("INSERT INTO schema_version VALUES (?)").run(version);
  d.close();
  return path;
}

test("new, dashboards-only and workspaces-only databases all become the same", () => {
  const fresh = file();
  open(fresh);
  const want = shape(fresh);
  assert.ok(want.clients && want.shipments.includes("workspace_id") && want.decisions.includes("client_id") && want.users.includes("client_id"));
  // The list without the clients step, which stands on its own as CLIENTS: base, then the dashboards.
  const dashboards = steps.all.slice(0, -1);
  const fromDashboards = made(dashboards, dashboards.length);
  open(fromDashboards);
  assert.deepEqual(shape(fromDashboards), want);
  const fromWorkspaces = made([steps.all[0], steps.all[1], steps.clients], 3);
  open(fromWorkspaces);
  assert.deepEqual(shape(fromWorkspaces), want);
  open(fromWorkspaces); // and again
  assert.deepEqual(shape(fromWorkspaces), want);
});
