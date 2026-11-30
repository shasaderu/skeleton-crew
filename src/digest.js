'use strict';
const { wibDay, nextDigestAt } = require('./time');
const { listItems } = require('./items');

// Keep in sync with public/lib.js
const CLOSED = ['done', 'missed'];
const LIVE_STATUSES = ['registered', 'building', 'active'];
const URGENT_MS = 72 * 3600 * 1000;

function computeSummary(items, now = Date.now()) {
  const open = items.filter((i) => !CLOSED.includes(i.status));
  const live = open.filter((i) => LIVE_STATUSES.includes(i.status) && i.deadline);
  const t = (i) => Date.parse(i.deadline);
  const overdue = live.filter((i) => t(i) < now);
  const urgent = live.filter((i) => t(i) >= now && t(i) - now <= URGENT_MS);
  const nearest = open.filter((i) => i.deadline && t(i) >= now).sort((a, b) => t(a) - t(b))[0] || null;
  return {
    openCount: open.length,
    urgentCount: urgent.length,
    overdueCount: overdue.length,
    nearestTitle: nearest ? nearest.title : null,
    nearestDeadline: nearest ? nearest.deadline : null,
  };
}

async function runDigest(store, now = Date.now()) {
  const s = computeSummary(await listItems(store), now);
  const computedAt = new Date(now).toISOString();
  await store.execute(`INSERT INTO digests (computedAt,openCount,urgentCount,overdueCount,nearestTitle,nearestDeadline)
    VALUES (?,?,?,?,?,?)`, [computedAt, s.openCount, s.urgentCount, s.overdueCount, s.nearestTitle, s.nearestDeadline]);
  // One year of dailies is plenty.
  await store.execute('DELETE FROM digests WHERE id NOT IN (SELECT id FROM digests ORDER BY id DESC LIMIT 400)');
  return { computedAt, ...s };
}

async function latestDigest(store) {
  const { rows } = await store.execute(
    'SELECT computedAt,openCount,urgentCount,overdueCount,nearestTitle,nearestDeadline FROM digests ORDER BY id DESC LIMIT 1');
  return rows[0] || null;
}

// Long-running servers only (Docker/Render/local). On Vercel, Vercel Cron calls /api/cron/digest instead.
async function startScheduler(store, log = console.log) {
  const last = await latestDigest(store);
  if (!last || wibDay(Date.parse(last.computedAt)) !== wibDay(Date.now())) {
    log('digest: catch-up run', await runDigest(store));
  }
  let timer;
  const arm = () => {
    const delay = Math.min(nextDigestAt() - Date.now(), 2 ** 31 - 1);
    timer = setTimeout(async () => {
      try { log('digest: scheduled run', await runDigest(store)); } catch (e) { log('digest failed', e); }
      arm();
    }, delay);
    timer.unref?.();
  };
  arm();
  return () => clearTimeout(timer);
}

module.exports = { computeSummary, runDigest, latestDigest, startScheduler };
