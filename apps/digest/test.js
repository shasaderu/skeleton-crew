'use strict';
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const { groupItems, summarize, formatDeadline } = require('./lib/digest');
const { createHandler } = require('./lib/handler');
const { boardUrl, DEFAULT_BOARD_API_URL } = require('./lib/board');

const NOW = Date.parse('2026-11-30T12:00:00+07:00');
const h = (n) => new Date(NOW + n * 3600e3).toISOString();
const items = [
  { title: 'Late', kind: 'hackathon', platform: 'Devpost', prize: '$1', deadline: h(-5), status: 'building' },
  { title: 'Soon', kind: 'bounty', platform: 'Superteam', prize: '$2', deadline: h(10), status: 'registered' },
  { title: 'Later <b>x</b>', kind: 'onchain', platform: 'P', prize: '0.5 ETH', deadline: h(100), status: 'active', link: 'javascript:alert(1)' },
  { title: 'Waiting past', kind: 'bounty', platform: 'P', prize: '', deadline: h(-50), status: 'waiting' },
  { title: 'No deadline', kind: 'bounty', platform: 'P', prize: 'TBD', deadline: null, status: 'parked', link: 'https://example.com/a?b=1&c=2' },
  { title: 'Finished', kind: 'bounty', platform: 'P', prize: '', deadline: h(5), status: 'done' },
];

test('grouping', () => {
  const g = groupItems(items, NOW);
  assert.deepStrictEqual(g.overdue.map((i) => i.title), ['Late']);
  assert.deepStrictEqual(g.due24h.map((i) => i.title), ['Soon']);
  assert.deepStrictEqual(g.active.map((i) => i.title), ['Waiting past', 'Later <b>x</b>', 'No deadline']);
  assert.deepStrictEqual(summarize(g), { overdue: 1, due24h: 1, active: 3, total: 5 });
});

test('formatDeadline uses WIB', () => {
  assert.strictEqual(formatDeadline('2026-12-05T05:00:00+07:00'), '5 Dec 2026, 05:00 WIB');
  assert.strictEqual(formatDeadline(null), 'No deadline');
});

test('boardUrl default and trailing slash', () => {
  assert.strictEqual(boardUrl({}), DEFAULT_BOARD_API_URL);
  assert.strictEqual(boardUrl({ BOARD_API_URL: 'http://x.test//' }), 'http://x.test');
});

async function withServer(fn, run) {
  const board = http.createServer(fn);
  await new Promise((r) => board.listen(0, r));
  const boardPort = board.address().port;
  const app = http.createServer(createHandler({ env: { BOARD_API_URL: `http://127.0.0.1:${boardPort}` }, now: () => NOW }));
  await new Promise((r) => app.listen(0, r));
  try { await run(`http://127.0.0.1:${app.address().port}`); } finally { app.close(); board.close(); }
}

test('renders page from board API, escapes, no unsafe links', async () => {
  let hit = '';
  await withServer((req, res) => { hit = req.url; res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(items)); }, async (url) => {
    const r = await fetch(url + '/');
    const html = await r.text();
    assert.strictEqual(r.status, 200);
    assert.strictEqual(hit, '/api/items');
    assert.match(html, /Monday, 30 Nov 2026/);
    assert.match(html, /Overdue \(1\)/);
    assert.match(html, /Due in 24h \(1\)/);
    assert.match(html, /Later &lt;b&gt;x&lt;\/b&gt;/);
    assert.doesNotMatch(html, /javascript:/);
    assert.match(html, /href="https:\/\/example\.com\/a\?b=1&amp;c=2"/);
    assert.doesNotMatch(html, /Finished/);
  });
});

test('502 when board fails, 405 on writes, 404, healthz', async () => {
  await withServer((req, res) => { res.statusCode = 500; res.end('no'); }, async (url) => {
    assert.strictEqual((await fetch(url + '/')).status, 502);
    assert.strictEqual((await fetch(url + '/', { method: 'POST' })).status, 405);
    assert.strictEqual((await fetch(url + '/nope')).status, 404);
    const hz = await fetch(url + '/healthz');
    assert.strictEqual(hz.status, 200);
    assert.deepStrictEqual(await hz.json(), { ok: true });
  });
});

test('502 on invalid body', async () => {
  await withServer((req, res) => { res.end('{"not":"array"}'); }, async (url) => {
    assert.strictEqual((await fetch(url + '/')).status, 502);
  });
});
