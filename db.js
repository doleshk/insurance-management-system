const path = require("path");

function createMySqlPool() {
  const mysql = require("mysql2/promise");
  return mysql.createPool({
    host: process.env.DB_HOST || "localhost",
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || "root",
    password: process.env.DB_PASSWORD || "",
    database: process.env.DB_NAME || "insurance_management",
    waitForConnections: true,
    connectionLimit: 10,
  });
}

const SQLITE_SCHEMA = `
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  full_name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  phone TEXT,
  role TEXT NOT NULL DEFAULT 'policyholder' CHECK(role IN ('policyholder','agent','admin')),
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS policies (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  policy_code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  type TEXT NOT NULL CHECK(type IN ('health','vehicle','life')),
  description TEXT,
  coverage_amount REAL NOT NULL,
  base_rate REAL NOT NULL,
  min_tenure INTEGER NOT NULL DEFAULT 1,
  max_tenure INTEGER NOT NULL DEFAULT 30,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS subscriptions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  policy_id INTEGER NOT NULL REFERENCES policies(id),
  agent_id INTEGER NULL REFERENCES users(id),
  sum_insured REAL NOT NULL,
  tenure_years INTEGER NOT NULL,
  annual_premium REAL NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending_payment' CHECK(status IN ('pending_payment','active','expired','cancelled')),
  start_date TEXT NULL,
  end_date TEXT NULL,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  subscription_id INTEGER NOT NULL REFERENCES subscriptions(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  amount REAL NOT NULL,
  payment_ref TEXT NOT NULL UNIQUE,
  method TEXT NOT NULL DEFAULT 'SIMULATED',
  status TEXT NOT NULL CHECK(status IN ('success','failed')),
  paid_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS claims (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  subscription_id INTEGER NOT NULL REFERENCES subscriptions(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  claim_amount REAL NOT NULL,
  reason TEXT NOT NULL,
  incident_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'submitted' CHECK(status IN ('submitted','under_review','approved','rejected','paid')),
  reviewer_id INTEGER NULL REFERENCES users(id),
  review_note TEXT,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT DEFAULT CURRENT_TIMESTAMP
);

INSERT OR IGNORE INTO policies
(policy_code,name,type,description,coverage_amount,base_rate,min_tenure,max_tenure) VALUES
('HLT-001','Care Basic','health','Basic hospitalisation cover for demonstration.',500000,0.045,1,5),
('HLT-002','Care Plus','health','Higher health cover with a longer tenure option.',1000000,0.038,1,5),
('VEH-001','Motor Secure','vehicle','Vehicle protection plan for educational simulation.',800000,0.032,1,3),
('LIF-001','Life Protect','life','Term life cover for demonstration purposes.',2500000,0.012,5,30),
('LIF-002','Family Future','life','Long-term life protection example plan.',5000000,0.010,5,30);
`;

function createSqlitePool() {
  const { DatabaseSync } = require("node:sqlite");
  const dbPath =
    process.env.SQLITE_PATH ||
    path.join(__dirname, "database", "insurance_management.sqlite");
  const db = new DatabaseSync(dbPath);
  db.exec(SQLITE_SCHEMA);

  const runQuery = async (sql, params = []) => {
    const cleanSql = sql.replace(/\s+FOR\s+UPDATE\b/gi, "");
    const normParams = params.map((v) => (v === undefined ? null : v));
    try {
      const stmt = db.prepare(cleanSql);
      if (/^\s*(SELECT|PRAGMA|WITH)\b/i.test(cleanSql)) {
        return [stmt.all(...normParams)];
      }
      const info = stmt.run(...normParams);
      return [{ insertId: Number(info.lastInsertRowid), affectedRows: info.changes }];
    } catch (err) {
      if (err && typeof err.message === "string" && err.message.includes("UNIQUE constraint failed")) {
        err.code = "ER_DUP_ENTRY";
      }
      throw err;
    }
  };

  return {
    driver: "sqlite",
    dbPath,
    execute: runQuery,
    query: runQuery,
    async getConnection() {
      let inTx = false;
      return {
        execute: runQuery,
        query: runQuery,
        async beginTransaction() {
          db.exec("BEGIN IMMEDIATE");
          inTx = true;
        },
        async commit() {
          if (inTx) {
            db.exec("COMMIT");
            inTx = false;
          }
        },
        async rollback() {
          if (inTx) {
            db.exec("ROLLBACK");
            inTx = false;
          }
        },
        release() {},
      };
    },
  };
}

const useMySql = (process.env.DB_CLIENT || "").toLowerCase() === "mysql";
const pool = useMySql ? createMySqlPool() : createSqlitePool();
pool.driver = useMySql ? "mysql" : "sqlite";

module.exports = pool;
