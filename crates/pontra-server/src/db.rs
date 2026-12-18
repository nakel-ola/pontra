//! Storage: one SQLite file.

use std::path::Path;
use std::sync::{Mutex, MutexGuard};

use rusqlite::Connection;

pub struct Db(Mutex<Connection>);

const SCHEMA: &str = r#"
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

-- What people sent, from the app or the website. Never shown in public.
CREATE TABLE IF NOT EXISTS reports (
  id            TEXT PRIMARY KEY,
  domain        TEXT NOT NULL,
  reason        TEXT NOT NULL,
  note          TEXT NOT NULL DEFAULT '',
  last_task     TEXT,               -- JSON, only when the person chose to include it
  email         TEXT,
  source        TEXT NOT NULL,      -- app | web
  pontra_version TEXT,
  sender        TEXT NOT NULL,      -- a salted hash of the sender's address, to spot floods
  status        TEXT NOT NULL DEFAULT 'open',   -- open | dismissed | actioned
  created_at    INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS reports_domain ON reports(domain);
CREATE INDEX IF NOT EXISTS reports_status ON reports(status);

-- Every website ever blocked. Public.
CREATE TABLE IF NOT EXISTS blocks (
  domain        TEXT PRIMARY KEY,
  reason        TEXT NOT NULL,      -- impersonation | misuse | overreach | other
  summary       TEXT NOT NULL,      -- one public sentence
  status        TEXT NOT NULL,      -- blocked | unblocked
  since         INTEGER NOT NULL,
  unblocked_at  INTEGER,
  unblock_note  TEXT
);

-- Appeals from the people who run a blocked website.
CREATE TABLE IF NOT EXISTS appeals (
  id            TEXT PRIMARY KEY,
  token_hash    TEXT NOT NULL,
  domain        TEXT NOT NULL,
  verify_value  TEXT NOT NULL,
  verified_at   INTEGER,
  verify_method TEXT,               -- dns | file
  message       TEXT,
  email         TEXT,
  status        TEXT NOT NULL,      -- draft | review | lifted | kept
  decision      TEXT,               -- the reason we give back
  created_at    INTEGER NOT NULL,
  submitted_at  INTEGER,
  decided_at    INTEGER
);
CREATE INDEX IF NOT EXISTS appeals_domain ON appeals(domain);

-- The public history: every block, unblock and appeal decision.
CREATE TABLE IF NOT EXISTS changes (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  domain        TEXT NOT NULL,
  kind          TEXT NOT NULL,      -- blocked | unblocked | appeal_opened | appeal_kept | appeal_lifted
  detail        TEXT NOT NULL DEFAULT '',
  at            INTEGER NOT NULL
);

-- The signed list the apps download.
CREATE TABLE IF NOT EXISTS list (
  id            INTEGER PRIMARY KEY CHECK (id = 1),
  version       INTEGER NOT NULL,
  body          TEXT NOT NULL
);
"#;

impl Db {
    pub fn open(path: &Path) -> anyhow::Result<Self> {
        Self::from(Connection::open(path)?)
    }

    pub fn memory() -> anyhow::Result<Self> {
        Self::from(Connection::open_in_memory()?)
    }

    fn from(conn: Connection) -> anyhow::Result<Self> {
        conn.execute_batch(SCHEMA)?;
        conn.busy_timeout(std::time::Duration::from_secs(5))?;
        Ok(Self(Mutex::new(conn)))
    }

    pub fn conn(&self) -> MutexGuard<'_, Connection> {
        self.0.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
    }
}
