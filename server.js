'use strict';
// Long-running server: local dev, Docker, Render. Uses a SQLite file (or Turso if TURSO_DATABASE_URL is set).
const http = require('node:http');
const path = require('node:path');
const { storeFromEnv } = require('./src/store');
const { init } = require('./src/db');
const { startScheduler } = require('./src/digest');
const { createHandler } = require('./src/app');

const PORT = Number(process.env.PORT) || 3000;
const ADMIN_TOKEN = process.env.ADMIN_TOKEN || '';
const PRODUCTION = process.env.NODE_ENV === 'production';

async function start() {
  const store = storeFromEnv(process.env, { dbPath: path.join(__dirname, 'data', 'skeleton.db') });
  const seedRows = require(process.env.SEED_PATH ? path.resolve(process.env.SEED_PATH) : './seed/items.json');
  const seeded = await init(store, seedRows);
  console.log(seeded.seeded ? `seeded ${seeded.count} items` : 'already seeded, skipping');
  await startScheduler(store);

  const handler = createHandler(async () => store, {
    adminToken: ADMIN_TOKEN,
    cronSecret: process.env.CRON_SECRET || '',
    requireToken: PRODUCTION,
  });
  const server = http.createServer(handler);
  server.listen(PORT, '0.0.0.0', () => {
    const auth = ADMIN_TOKEN ? 'on' : PRODUCTION ? 'MISSING (writes disabled)' : 'off (dev)';
    console.log(`Skeleton Crew on :${PORT} store=${store.kind} auth=${auth}`);
  });
  const stop = () => server.close(() => { store.close(); process.exit(0); });
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
}

start().catch((e) => { console.error('startup failed:', e); process.exit(1); });
