// Local database for companies and users (experimental, this computer only).
// File: frontend/.data/jinchin.db, git-ignored. JINCHIN_DB=":memory:" for tests.
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";

const CLIENTS = `CREATE TABLE clients (
     id TEXT PRIMARY KEY,
     company_id TEXT NOT NULL REFERENCES companies(id),
     name TEXT NOT NULL,
     created_at TEXT NOT NULL
   );
   CREATE INDEX clients_company ON clients(company_id);
   ALTER TABLE users ADD COLUMN client_id TEXT REFERENCES clients(id);
   ALTER TABLE decisions ADD COLUMN client_id TEXT REFERENCES clients(id);
   CREATE INDEX decisions_client ON decisions(client_id, created_at DESC);`;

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
  // Shipments, what is said about them, and the action log (live site: docs/supabase_v4_shipments.sql).
  `CREATE TABLE shipments (
     id TEXT PRIMARY KEY,
     company_id TEXT NOT NULL REFERENCES companies(id),
     created_by TEXT NOT NULL REFERENCES users(id),
     client_id TEXT REFERENCES users(id),
     assigned_to TEXT REFERENCES users(id),
     name TEXT NOT NULL,
     status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','checking','waiting','declared','released')),
     lines TEXT NOT NULL,
     created_at TEXT NOT NULL,
     updated_at TEXT NOT NULL
   );
   CREATE INDEX shipments_company ON shipments(company_id, updated_at DESC);
   CREATE TABLE shipment_messages (
     id TEXT PRIMARY KEY,
     company_id TEXT NOT NULL REFERENCES companies(id),
     shipment_id TEXT NOT NULL REFERENCES shipments(id),
     user_id TEXT NOT NULL REFERENCES users(id),
     kind TEXT NOT NULL CHECK (kind IN ('message','document')),
     text TEXT NOT NULL,
     created_at TEXT NOT NULL,
     done_at TEXT
   );
   CREATE INDEX shipment_messages_company ON shipment_messages(company_id, created_at DESC);
   CREATE TABLE audit (
     id TEXT PRIMARY KEY,
     company_id TEXT NOT NULL REFERENCES companies(id),
     user_id TEXT NOT NULL REFERENCES users(id),
     action TEXT NOT NULL,
     detail TEXT NOT NULL,
     created_at TEXT NOT NULL
   );
   CREATE INDEX audit_company ON audit(company_id, created_at DESC);`,
  // Demo requests from the public start page (live site: docs/supabase_v6_demo_requests.sql).
  `CREATE TABLE demo_requests (
     id TEXT PRIMARY KEY,
     name TEXT NOT NULL,
     company TEXT NOT NULL,
     email TEXT NOT NULL,
     phone TEXT,
     message TEXT,
     created_at TEXT NOT NULL
   );`,
  "ALTER TABLE demo_requests ADD COLUMN monthly_volume TEXT;",
  // Questions to the client, their answers, and when each status was set (live site: docs/supabase_v7_clarifications.sql).
  // SQLite cannot change a CHECK, so the table is made again with the same rows.
  `CREATE TABLE shipment_messages_new (
     id TEXT PRIMARY KEY,
     company_id TEXT NOT NULL REFERENCES companies(id),
     shipment_id TEXT NOT NULL REFERENCES shipments(id),
     user_id TEXT NOT NULL REFERENCES users(id),
     kind TEXT NOT NULL CHECK (kind IN ('message','document','question','answer','status')),
     text TEXT NOT NULL,
     line INTEGER,
     reply_to TEXT,
     created_at TEXT NOT NULL,
     done_at TEXT
   );
   INSERT INTO shipment_messages_new (id, company_id, shipment_id, user_id, kind, text, created_at, done_at)
     SELECT id, company_id, shipment_id, user_id, kind, text, created_at, done_at FROM shipment_messages ORDER BY created_at, rowid;
   DROP TABLE shipment_messages;
   ALTER TABLE shipment_messages_new RENAME TO shipment_messages;
   CREATE INDEX shipment_messages_company ON shipment_messages(company_id, created_at DESC);`,
  // Hand-overs between declarants and seniors; who took a shipment and which invoices joined it (live site: docs/supabase_v8_review.sql).
  `CREATE TABLE decision_events (
     id TEXT PRIMARY KEY,
     company_id TEXT NOT NULL REFERENCES companies(id),
     decision_id TEXT NOT NULL REFERENCES decisions(id),
     user_id TEXT NOT NULL REFERENCES users(id),
     kind TEXT NOT NULL CHECK (kind IN ('escalate','return','resolve')),
     text TEXT NOT NULL,
     created_at TEXT NOT NULL,
     seen_at TEXT
   );
   CREATE INDEX decision_events_company ON decision_events(company_id, created_at DESC);
   CREATE INDEX decision_events_decision ON decision_events(decision_id);
   CREATE TABLE shipment_messages_new (
     id TEXT PRIMARY KEY,
     company_id TEXT NOT NULL REFERENCES companies(id),
     shipment_id TEXT NOT NULL REFERENCES shipments(id),
     user_id TEXT NOT NULL REFERENCES users(id),
     kind TEXT NOT NULL CHECK (kind IN ('message','document','question','answer','status','assigned','invoice')),
     text TEXT NOT NULL,
     line INTEGER,
     reply_to TEXT,
     created_at TEXT NOT NULL,
     done_at TEXT
   );
   INSERT INTO shipment_messages_new SELECT id, company_id, shipment_id, user_id, kind, text, line, reply_to, created_at, done_at FROM shipment_messages ORDER BY created_at, rowid;
   DROP TABLE shipment_messages;
   ALTER TABLE shipment_messages_new RENAME TO shipment_messages;
   CREATE INDEX shipment_messages_company ON shipment_messages(company_id, created_at DESC);`,
  // Why a code was handed on, what is not known about the product, and why a code was corrected (live site: docs/supabase_v9_reasons.sql).
  `ALTER TABLE decision_events ADD COLUMN reason TEXT;
   ALTER TABLE decision_events ADD COLUMN missing TEXT;
   ALTER TABLE decisions ADD COLUMN changed_from TEXT;
   ALTER TABLE decisions ADD COLUMN change_reason TEXT;`,
  // Customers' details, saved quotes, and a shipment's deadline and papers (live site: docs/supabase_v10_coordinator.sql).
  // Every shipment so far was made from an invoice, so that paper is here.
  `CREATE TABLE customers (
     user_id TEXT PRIMARY KEY REFERENCES users(id),
     company_id TEXT NOT NULL REFERENCES companies(id),
     contact TEXT,
     phone TEXT,
     reg_no TEXT,
     address TEXT,
     note TEXT,
     updated_at TEXT NOT NULL
   );
   CREATE UNIQUE INDEX customers_reg ON customers(company_id, reg_no);
   CREATE TABLE quotes (
     id TEXT PRIMARY KEY,
     company_id TEXT NOT NULL REFERENCES companies(id),
     created_by TEXT NOT NULL REFERENCES users(id),
     client_id TEXT REFERENCES users(id),
     client_name TEXT NOT NULL,
     number TEXT NOT NULL,
     status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','sent','accepted','declined')),
     days INTEGER NOT NULL,
     issued_on TEXT,
     valid_until TEXT,
     total REAL NOT NULL,
     products INTEGER NOT NULL,
     input TEXT NOT NULL,
     sheet TEXT NOT NULL,
     shipment_id TEXT REFERENCES shipments(id),
     created_at TEXT NOT NULL,
     updated_at TEXT NOT NULL
   );
   CREATE INDEX quotes_company ON quotes(company_id, updated_at DESC);
   ALTER TABLE shipments ADD COLUMN due TEXT;
   ALTER TABLE shipments ADD COLUMN papers TEXT NOT NULL DEFAULT '{"invoice":"in"}';`,
  // An administrator's professional work, the company's profile, and what exactly an action changed (live site: docs/supabase_v11_admin.sql).
  `ALTER TABLE users ADD COLUMN work_role TEXT CHECK (work_role IN ('senior','broker','sales'));
   ALTER TABLE companies ADD COLUMN reg_no TEXT;
   ALTER TABLE companies ADD COLUMN phone TEXT;
   ALTER TABLE companies ADD COLUMN email TEXT;
   ALTER TABLE companies ADD COLUMN address TEXT;
   ALTER TABLE companies ADD COLUMN quote_days INTEGER NOT NULL DEFAULT 7;
   ALTER TABLE companies ADD COLUMN quote_terms TEXT;
   ALTER TABLE audit ADD COLUMN old_value TEXT;
   ALTER TABLE audit ADD COLUMN new_value TEXT;
   ALTER TABLE audit ADD COLUMN ref TEXT;`,
  // Client workspaces: the client companies a brokerage serves (docs/supabase_v4_client_workspaces.sql).
  CLIENTS,
  // The client company a shipment belongs to (live site: docs/supabase_v12_workspaces.sql). client_id is the person there.
  `ALTER TABLE shipments ADD COLUMN workspace_id TEXT REFERENCES clients(id);
   CREATE INDEX shipments_workspace ON shipments(workspace_id, updated_at DESC);`,
];

/** Before both lines of work were joined, client workspaces came right after the first steps: such a file has them already. */
const BEFORE_CLIENTS = MIGRATIONS.findIndex((m) => m.includes("CREATE TABLE shipments ("));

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
  const has = (table: string) => !!d.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table);
  if (v === BEFORE_CLIENTS + 1 && has("clients") && !has("shipments")) v = BEFORE_CLIENTS;
  for (; v < MIGRATIONS.length; v++) {
    d.exec("BEGIN");
    try {
      if (MIGRATIONS[v] !== CLIENTS || !has("clients")) d.exec(MIGRATIONS[v]);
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
