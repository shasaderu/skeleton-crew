'use strict';
// Vercel serverless entry. vercel.json rewrites /api/* here; static files come from public/.
// Vercel's filesystem is ephemeral, so this entry requires Turso (TURSO_DATABASE_URL + TURSO_AUTH_TOKEN).
const { tursoStore } = require('../src/store');
const { init } = require('../src/db');
const { createHandler } = require('../src/app');
const seedRows = require('../seed/items.json');

let ready; // one init (migrate + seed-once) per warm instance
function getStore() {
  if (!ready) {
    ready = (async () => {
      if (!process.env.TURSO_DATABASE_URL) throw new Error('TURSO_DATABASE_URL is not set');
      const store = tursoStore(process.env.TURSO_DATABASE_URL, process.env.TURSO_AUTH_TOKEN);
      await init(store, seedRows);
      return store;
    })().catch((e) => { ready = undefined; throw e; });
  }
  return ready;
}

module.exports = createHandler(getStore, {
  adminToken: process.env.ADMIN_TOKEN || '',
  cronSecret: process.env.CRON_SECRET || '',
  requireToken: true,
});
