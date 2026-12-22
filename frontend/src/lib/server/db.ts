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
  // Codes a company approved or sent for checking (the live site keeps these in Supabase).
  `CREATE TABLE decisions (
     id TEXT PRIMARY KEY,
     company_id TEXT NOT NULL REFERENCES companies(id),
     user_id TEXT NOT NULL REFERENCES users(id),
     submitted_role TEXT NOT NULL,
     created_at TEXT NOT NULL,
     description TEXT NOT NULL,
     suggested_code TEXT NOT NULL,
     chosen_code TEXT NOT NULL,
     status TEXT NOT NULL CHECK (status IN ('accepted','review','resolved')),
     candidates TEXT NOT NULL,
     note TEXT,
     resolved_at TEXT,
     resolved_by TEXT REFERENCES users(id),
     nat_code TEXT,
     model TEXT,
     prompt_version TEXT,
     tariff_edition TEXT,
     confidence REAL,
     reason TEXT
   );
   CREATE INDEX decisions_company ON decisions(company_id, created_at DESC);`,
  // Client workspaces: the client companies a brokerage serves (docs/supabase_v4_client_workspaces.sql).
  `CREATE TABLE clients (
     id TEXT PRIMARY KEY,
     company_id TEXT NOT NULL REFERENCES companies(id),
     name TEXT NOT NULL,
     created_at TEXT NOT NULL
   );
   CREATE INDEX clients_company ON clients(company_id);
   ALTER TABLE users ADD COLUMN client_id TEXT REFERENCES clients(id);
   ALTER TABLE decisions ADD COLUMN client_id TEXT REFERENCES clients(id);
   CREATE INDEX decisions_client ON decisions(client_id, created_at DESC);`,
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
