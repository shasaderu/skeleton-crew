'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const SCHEMA = `
CREATE TABLE IF NOT EXISTS items (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('hackathon','bounty','onchain')),
  platform TEXT NOT NULL DEFAULT '',
  prize TEXT NOT NULL DEFAULT '',
  deadline TEXT,
  status TEXT NOT NULL CHECK (status IN
    ('registered','building','submitted','waiting','active','parked','done','missed')),
  nextAction TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  link TEXT NOT NULL DEFAULT '',
  createdAt TEXT NOT NULL,
  updatedAt TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_items_deadline ON items (deadline);
CREATE TABLE IF NOT EXISTS digests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  computedAt TEXT NOT NULL,
  openCount INTEGER NOT NULL,
  urgentCount INTEGER NOT NULL,
  overdueCount INTEGER NOT NULL,
  nearestTitle TEXT,
  nearestDeadline TEXT
);
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT);
`;

function openDb(dbPath) {
  if (dbPath !== ':memory:') fs.mkdirSync(path.dirname(path.resolve(dbPath)), { recursive: true });
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  db.exec(SCHEMA);
  return db;
}

// Seed exactly once. The 'seeded' flag makes later deletes permanent.
function seedOnce(db, seedPath, createItem) {
  const flag = db.prepare("SELECT value FROM meta WHERE key = 'seeded'").get();
  if (flag) return { seeded: false, count: 0 };
  let rows = [];
  if (fs.existsSync(seedPath)) {
    rows = JSON.parse(fs.readFileSync(seedPath, 'utf8'));
    if (!Array.isArray(rows)) throw new Error('seed file must be a JSON array');
  }
  db.exec('BEGIN');
  try {
    for (const r of rows) createItem(db, r);
    db.prepare("INSERT INTO meta (key, value) VALUES ('seeded', ?)").run(new Date().toISOString());
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
  return { seeded: true, count: rows.length };
}

module.exports = { openDb, seedOnce };
