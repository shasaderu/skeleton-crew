'use strict';
const { buildInsert } = require('./items');

// One statement per entry (Turso's HTTP API executes a single statement per request).
const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS items (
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
  )`,
  'CREATE INDEX IF NOT EXISTS idx_items_deadline ON items (deadline)',
  `CREATE TABLE IF NOT EXISTS digests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    computedAt TEXT NOT NULL,
    openCount INTEGER NOT NULL,
    urgentCount INTEGER NOT NULL,
    overdueCount INTEGER NOT NULL,
    nearestTitle TEXT,
    nearestDeadline TEXT
  )`,
  'CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT)',
];

async function migrate(store) {
  for (const sql of SCHEMA) await store.execute(sql);
}

// Seed exactly once. The 'seeded' meta row is written in the same transaction as the items,
// so later deletes are permanent and a failed seed leaves nothing behind.
async function seedOnce(store, rows) {
  const { rows: flag } = await store.execute("SELECT value FROM meta WHERE key = 'seeded'");
  if (flag.length) return { seeded: false, count: 0 };
  if (!Array.isArray(rows)) throw new Error('seed data must be a JSON array');
  const stmts = rows.map((r, i) => buildInsert(r, i));
  // INSERT (not upsert) on the PK makes a concurrent second seeder fail and roll back.
  stmts.push({ sql: "INSERT INTO meta (key, value) VALUES ('seeded', ?)", args: [new Date().toISOString()] });
  try {
    await store.transaction(stmts);
  } catch (e) {
    const { rows: again } = await store.execute("SELECT value FROM meta WHERE key = 'seeded'");
    if (again.length) return { seeded: false, count: 0 }; // lost a race with another instance
    throw e;
  }
  return { seeded: true, count: rows.length };
}

async function init(store, seedRows) {
  await migrate(store);
  return seedOnce(store, seedRows);
}

module.exports = { migrate, seedOnce, init };
