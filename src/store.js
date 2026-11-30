'use strict';
// Storage adapters with one async interface:
//   execute(sql, args[])   -> { rows: object[], changes: number }
//   transaction(stmts[])   -> atomic run of [{ sql, args }]
// Local / Docker / Render: node:sqlite file. Vercel (serverless, ephemeral disk): Turso over HTTP.
const fs = require('node:fs');
const path = require('node:path');

function sqliteStore(dbPath) {
  const { DatabaseSync } = require('node:sqlite');
  if (dbPath !== ':memory:') fs.mkdirSync(path.dirname(path.resolve(dbPath)), { recursive: true });
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;');
  const run = (sql, args = []) => {
    const st = db.prepare(sql);
    if (/^\s*(SELECT|PRAGMA|WITH)/i.test(sql)) return { rows: st.all(...args).map((r) => ({ ...r })), changes: 0 };
    return { rows: [], changes: Number(st.run(...args).changes) };
  };
  return {
    kind: 'sqlite',
    async execute(sql, args) { return run(sql, args); },
    async transaction(stmts) {
      db.exec('BEGIN IMMEDIATE');
      try { for (const s of stmts) run(s.sql, s.args); db.exec('COMMIT'); }
      catch (e) { db.exec('ROLLBACK'); throw e; }
    },
    close() { db.close(); },
  };
}

// --- Turso / libSQL "Hrana over HTTP" (POST /v2/pipeline), dependency-free via fetch ---
function toValue(v) {
  if (v === null || v === undefined) return { type: 'null' };
  if (typeof v === 'number') return Number.isInteger(v) ? { type: 'integer', value: String(v) } : { type: 'float', value: v };
  if (typeof v === 'boolean') return { type: 'integer', value: v ? '1' : '0' };
  return { type: 'text', value: String(v) };
}
function fromValue(v) {
  switch (v.type) {
    case 'null': return null;
    case 'integer': return Number(v.value);
    case 'float': return v.value;
    case 'blob': return Buffer.from(v.base64, 'base64');
    default: return v.value;
  }
}
function toRows(result) {
  const names = result.cols.map((c) => c.name);
  return result.rows.map((r) => Object.fromEntries(r.map((v, i) => [names[i], fromValue(v)])));
}

function tursoStore(rawUrl, authToken, fetchImpl = globalThis.fetch) {
  const base = rawUrl.replace(/^libsql:\/\//, 'https://').replace(/\/+$/, '');
  async function pipeline(requests) {
    const res = await fetchImpl(`${base}/v2/pipeline`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}) },
      body: JSON.stringify({ requests: [...requests, { type: 'close' }] }),
    });
    if (!res.ok) throw new Error(`turso HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const body = await res.json();
    return body.results.slice(0, requests.length).map((r) => {
      if (r.type === 'error') throw new Error(`turso: ${r.error.message}`);
      return r.response;
    });
  }
  const stmt = (sql, args = []) => ({ sql, args: args.map(toValue) });
  return {
    kind: 'turso',
    async execute(sql, args) {
      const [resp] = await pipeline([{ type: 'execute', stmt: stmt(sql, args) }]);
      return { rows: toRows(resp.result), changes: resp.result.affected_row_count };
    },
    // BEGIN, each step only if the previous succeeded, COMMIT, ROLLBACK if COMMIT didn't run/succeed.
    async transaction(stmts) {
      const all = [stmt('BEGIN IMMEDIATE'), ...stmts.map((s) => stmt(s.sql, s.args)), stmt('COMMIT')];
      const steps = all.map((s, i) => (i === 0 ? { stmt: s } : { stmt: s, condition: { type: 'ok', step: i - 1 } }));
      steps.push({ stmt: stmt('ROLLBACK'), condition: { type: 'not', cond: { type: 'ok', step: all.length - 1 } } });
      const [resp] = await pipeline([{ type: 'batch', batch: { steps } }]);
      const err = resp.result.step_errors.find((e) => e);
      if (err) throw new Error(`turso transaction failed: ${err.message}`);
    },
    close() {},
  };
}

function storeFromEnv(env = process.env, defaults = {}) {
  if (env.TURSO_DATABASE_URL) return tursoStore(env.TURSO_DATABASE_URL, env.TURSO_AUTH_TOKEN);
  return sqliteStore(env.DB_PATH || defaults.dbPath);
}

module.exports = { sqliteStore, tursoStore, storeFromEnv };
