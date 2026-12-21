// Local database for companies and users (experimental, this computer only).
// File: frontend/.data/jinchin.db, git-ignored. JINCHIN_DB=":memory:" for tests.
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";

const MIGRATIONS = [
  `CREATE TABLE companies (
     id TEXT PRIMARY KEY,
     name TEXT NOT NULL,
     created_at TEXT NOT NULL
   );
   CREATE TABLE users (
     id TEXT PRIMARY KEY,
     company_id TEXT NOT NULL REFERENCES companies(id),
     email TEXT NOT NULL UNIQUE,
     name TEXT NOT NULL,
     role TEXT NOT NULL,
     password_hash TEXT NOT NULL,
     active INTEGER NOT NULL DEFAULT 1,
     session_version INTEGER NOT NULL DEFAULT 1,
     created_at TEXT NOT NULL,
     last_login_at TEXT
   );
   CREATE INDEX users_company ON users(company_id);`,
];

let db: DatabaseSync | null = null;

export function dbPath(): string {
  return process.env.JINCHIN_DB || join(process.cwd(), ".data", "jinchin.db");
}

export function getDb(): DatabaseSync {
  if (db) return db;
  const path = dbPath();
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const d = new DatabaseSync(path);
  d.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 3000;");
  d.exec("CREATE TABLE IF NOT EXISTS schema_version (v INTEGER NOT NULL)");
  const row = d.prepare("SELECT v FROM schema_version").get();
  let v = row ? Number(row.v) : 0;
  if (!row) d.prepare("INSERT INTO schema_version (v) VALUES (0)").run();
  for (; v < MIGRATIONS.length; v++) {
    d.exec("BEGIN");
    try {
      d.exec(MIGRATIONS[v]);
      d.prepare("UPDATE schema_version SET v = ?").run(v + 1);
      d.exec("COMMIT");
    } catch (e) {
      d.exec("ROLLBACK");
      throw e;
    }
  }
  db = d;
  return d;
}

/** For tests: drop the open handle so the next getDb() starts fresh. */
export function closeDb(): void {
  db?.close();
  db = null;
}
