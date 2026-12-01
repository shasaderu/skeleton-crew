'use strict';
// `npm run verify`: end-to-end API check (spec task 10), run twice:
//   1. server.js-style handler on a SQLite file
//   2. the Vercel entry (api/index.js) against a local mock of Turso's /v2/pipeline HTTP API
// The mock follows the Hrana-over-HTTP request/response shapes. It proves the adapter and the
// Vercel entry work together; it is not a substitute for one real request against Turso.
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const seed = require('../seed/items.json');
let failures = 0;
const check = (cond, msg) => { if (cond) console.log(`ok    ${msg}`); else { failures++; console.error(`FAIL  ${msg}`); } };

function listen(handler) {
  return new Promise((r) => { const s = http.createServer(handler).listen(0, '127.0.0.1', () => r(s)); });
}

// ---- mock Turso ----
function mockTurso(token) {
  const db = new DatabaseSync(':memory:');
  const val = (v) => (v === null ? { type: 'null' } : typeof v === 'number' || typeof v === 'bigint'
    ? (Number.isInteger(Number(v)) ? { type: 'integer', value: String(v) } : { type: 'float', value: v })
    : { type: 'text', value: String(v) });
  const arg = (a) => (a.type === 'null' ? null : a.type === 'integer' ? Number(a.value) : a.value);
  function exec(stmt) {
    const st = db.prepare(stmt.sql);
    const args = (stmt.args || []).map(arg);
    const cols = st.columns();
    if (cols.length) {
      const rows = st.all(...args);
      return { cols: cols.map((c) => ({ name: c.name, decltype: null })), rows: rows.map((r) => cols.map((c) => val(r[c.name]))), affected_row_count: 0, last_insert_rowid: null };
    }
    const r = st.run(...args);
    return { cols: [], rows: [], affected_row_count: Number(r.changes), last_insert_rowid: String(r.lastInsertRowid) };
  }
  function evalCond(c, results, errors) {
    if (!c) return true;
    if (c.type === 'ok') return results[c.step] != null;
    if (c.type === 'error') return errors[c.step] != null;
    if (c.type === 'not') return !evalCond(c.cond, results, errors);
    if (c.type === 'and') return c.conds.every((x) => evalCond(x, results, errors));
    if (c.type === 'or') return c.conds.some((x) => evalCond(x, results, errors));
    throw new Error(`bad cond ${c.type}`);
  }
  const stats = { requests: 0, batches: 0 };
  return listen((req, res) => {
    if (req.url !== '/v2/pipeline' || req.method !== 'POST') { res.writeHead(404); return res.end(); }
    if (req.headers.authorization !== `Bearer ${token}`) { res.writeHead(401); return res.end('unauthorized'); }
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      stats.requests++;
      const results = JSON.parse(body).requests.map((r) => {
        try {
          if (r.type === 'close') return { type: 'ok', response: { type: 'close' } };
          if (r.type === 'execute') return { type: 'ok', response: { type: 'execute', result: exec(r.stmt) } };
          if (r.type === 'batch') {
            stats.batches++;
            const out = []; const errs = [];
            r.batch.steps.forEach((s, i) => {
              out[i] = null; errs[i] = null;
              if (!evalCond(s.condition, out, errs)) return;
              try { out[i] = exec(s.stmt); } catch (e) { errs[i] = { message: e.message }; }
            });
            return { type: 'ok', response: { type: 'batch', result: { step_results: out, step_errors: errs } } };
          }
          throw new Error(`unsupported request ${r.type}`);
        } catch (e) { return { type: 'error', error: { message: e.message } }; }
      });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ baton: null, base_url: null, results }));
    });
  }).then((server) => ({ server, stats }));
}

// ---- API scenario ----
async function scenario(label, base, token) {
  console.log(`\n== ${label}`);
  const call = async (method, p, body, auth = token) => {
    const r = await fetch(base + p, {
      method,
      headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(auth ? { Authorization: `Bearer ${auth}` } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await r.text();
    return { status: r.status, body: text ? JSON.parse(text) : null };
  };

  let r = await call('GET', '/api/items');
  check(r.status === 200 && r.body.length === seed.length, `seeded ${seed.length} items (got ${r.body.length})`);
  const titles = r.body.map((i) => i.title);
  check(titles[0] === 'Agent Cards #4259' && r.body.slice(-3).every((i) => i.deadline === null), 'sorted by deadline, no-deadline last');
  check(r.body.every((i) => i.deadline === null || i.deadline.endsWith('+07:00')), 'deadlines stored as WIB (+07:00)');
  const seedTitles = seed.map((s) => s.title).sort();
  check(JSON.stringify([...titles].sort()) === JSON.stringify(seedTitles), 'every seed title present');

  check((await call('POST', '/api/items', { title: 'x', kind: 'bounty' }, '')).status === 401, 'write without token -> 401');
  check((await call('POST', '/api/items', { title: 'x', kind: 'bounty' }, 'wrong')).status === 401, 'write with wrong token -> 401');
  check((await call('POST', '/api/items', { title: '', kind: 'bounty' })).status === 400, 'empty title -> 400');
  check((await call('POST', '/api/items', { title: 'x', kind: 'nope' })).status === 400, 'bad kind -> 400');
  check((await call('POST', '/api/items', { title: 'x', kind: 'bounty', deadline: 'garbage' })).status === 400, 'bad deadline -> 400');
  check((await call('POST', '/api/items', { title: 'x', kind: 'bounty', link: 'javascript:alert(1)' })).status === 400, 'non-http link -> 400');

  r = await call('POST', '/api/items', { title: 'T', kind: 'hackathon', deadline: '2026-12-02T10:00' });
  check(r.status === 201 && r.body.deadline === '2026-12-02T10:00:00+07:00' && r.body.status === 'registered', 'create: offset-less deadline read as WIB, default status');
  const id = r.body.id; const createdAt = r.body.createdAt;

  const chain = [];
  for (let i = 0; i < 4; i++) chain.push((await call('POST', `/api/items/${id}/advance`)).body.status);
  check(chain.join('>') === 'building>submitted>waiting>done', `advance chain ${chain.join('>')}`);
  check((await call('POST', `/api/items/${id}/advance`)).status === 409, 'advance from done -> 409');

  r = await call('PUT', `/api/items/${id}`, { status: 'parked', nextAction: 'later' });
  check(r.status === 200 && r.body.createdAt === createdAt && r.body.updatedAt > createdAt && r.body.title === 'T', 'partial update keeps createdAt/title, bumps updatedAt');
  check((await call('POST', `/api/items/${id}/advance`)).body.status === 'active', 'parked -> active');
  check((await call('POST', `/api/items/${id}/advance`)).body.status === 'done', 'active -> done');
  check((await call('PUT', `/api/items/${id}`, { status: 'bogus' })).status === 400, 'update with bad status -> 400');
  check((await call('PUT', `/api/items/${id}`, { deadline: null })).body.deadline === null, 'deadline can be cleared');

  r = await call('POST', '/api/items', { title: 'U', kind: 'onchain' });
  check((await call('POST', `/api/items/${r.body.id}/complete`)).body.status === 'done', 'complete -> done');
  check((await call('DELETE', `/api/items/${id}`)).status === 204, 'delete -> 204');
  check((await call('DELETE', `/api/items/${id}`)).status === 404, 'delete again -> 404');
  check((await call('PUT', '/api/items/nope', { title: 'z' })).status === 404, 'update missing -> 404');

  r = await call('POST', '/api/digest/run');
  check(r.status === 200 && typeof r.body.openCount === 'number' && 'nearestTitle' in r.body, `digest run: open ${r.body.openCount}, urgent ${r.body.urgentCount}, overdue ${r.body.overdueCount}`);
  check((await call('GET', '/api/digest')).body.computedAt === r.body.computedAt, 'latest digest readable');
}

async function cronChecks(base, cronSecret) {
  const get = (auth) => fetch(`${base}/api/cron/digest`, { headers: auth ? { Authorization: `Bearer ${auth}` } : {} });
  check((await get('')).status === 401, 'cron without secret -> 401');
  const r = await get(cronSecret);
  check(r.status === 200 && typeof (await r.json()).openCount === 'number', 'cron with CRON_SECRET -> digest');
}

async function main() {
  const TOKEN = 'verify-admin-token';
  const CRON = 'verify-cron-secret-123456';
  const { sqliteStore, tursoStore } = require('../src/store');
  const { init, seedOnce } = require('../src/db');
  const { createHandler } = require('../src/app');

  // 1. SQLite (server.js path)
  const dbFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sc-verify-')), 'v.db');
  const store = sqliteStore(dbFile);
  await init(store, seed);
  const s1 = await listen(createHandler(async () => store, { adminToken: TOKEN, cronSecret: CRON, requireToken: true }));
  const b1 = `http://127.0.0.1:${s1.address().port}`;
  await scenario('SQLite store (server.js / Docker / Render)', b1, TOKEN);
  await cronChecks(b1, CRON);

  // seed-once: delete a seed item, re-run init, it must stay deleted
  const first = (await store.execute('SELECT id FROM items ORDER BY deadline LIMIT 1')).rows[0].id;
  await store.execute('DELETE FROM items WHERE id = ?', [first]);
  const before = (await store.execute('SELECT COUNT(*) AS n FROM items')).rows[0].n;
  const again = await init(store, seed);
  const after = (await store.execute('SELECT COUNT(*) AS n FROM items')).rows[0].n;
  check(!again.seeded && before === after, `seed-once: re-init does not reseed (${before} -> ${after})`);

  // failed seed rolls back fully
  const s2store = sqliteStore(':memory:');
  const { migrate } = require('../src/db');
  await migrate(s2store);
  let threw = false;
  try { await seedOnce(s2store, [seed[0], { title: 'bad', kind: 'nope' }]); } catch { threw = true; }
  const leftover = (await s2store.execute('SELECT COUNT(*) AS n FROM items')).rows[0].n;
  check(threw && leftover === 0, 'invalid seed fails before writing anything');

  // production with no ADMIN_TOKEN refuses writes
  const s3 = await listen(createHandler(async () => store, { requireToken: true }));
  const r3 = await fetch(`http://127.0.0.1:${s3.address().port}/api/items`, { method: 'POST', body: '{}' });
  check(r3.status === 503, 'production without ADMIN_TOKEN -> writes 503');

  // 2. Vercel entry over mock Turso
  const TURSO_TOKEN = 'turso-test-token';
  const { server: turso, stats } = await mockTurso(TURSO_TOKEN);
  Object.assign(process.env, {
    TURSO_DATABASE_URL: `http://127.0.0.1:${turso.address().port}`,
    TURSO_AUTH_TOKEN: TURSO_TOKEN, ADMIN_TOKEN: TOKEN, CRON_SECRET: CRON,
  });
  const vercelHandler = require('../api/index.js');
  const s4 = await listen(vercelHandler);
  const b4 = `http://127.0.0.1:${s4.address().port}`;
  await scenario('Vercel entry (api/index.js) + Turso HTTP adapter', b4, TOKEN);
  await cronChecks(b4, CRON);
  check(stats.batches >= 1, `seed went through one transactional batch (${stats.batches} batch request(s))`);

  // concurrent cold starts must not double-seed
  const t2 = await mockTurso(TURSO_TOKEN);
  const url2 = `http://127.0.0.1:${t2.server.address().port}`;
  const a = tursoStore(url2, TURSO_TOKEN); const b = tursoStore(url2, TURSO_TOKEN);
  await migrate(a);
  const res = await Promise.all([seedOnce(a, seed), seedOnce(b, seed)]);
  const n = (await a.execute('SELECT COUNT(*) AS n FROM items')).rows[0].n;
  check(n === seed.length && res.filter((x) => x.seeded).length === 1, `two concurrent seeders -> seeded once (${n} items)`);
  check((await tursoStore(url2, 'wrong').execute('SELECT 1').catch((e) => e.message)).includes('401'), 'Turso auth failure surfaces as an error');

  for (const s of [s1, s3, s4, turso, t2.server]) s.close();
  console.log(failures ? `\n${failures} check(s) FAILED` : '\nall checks passed');
  process.exit(failures ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
