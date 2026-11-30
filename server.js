'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { openDb, seedOnce } = require('./src/db');
const items = require('./src/items');
const digest = require('./src/digest');

const PORT = Number(process.env.PORT) || 3000;
const DB_PATH = process.env.DB_PATH || path.join(__dirname, 'data', 'skeleton.db');
const ADMIN_TOKEN = process.env.ADMIN_TOKEN || '';
const PUBLIC_DIR = path.join(__dirname, 'public');
const MAX_BODY = 64 * 1024;

const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.png': 'image/png',
};

function send(res, status, body, headers = {}) {
  const isObj = body !== null && typeof body === 'object';
  const payload = status === 204 ? '' : isObj ? JSON.stringify(body) : String(body ?? '');
  res.writeHead(status, {
    'Content-Type': isObj ? 'application/json; charset=utf-8' : 'text/plain; charset=utf-8',
    'X-Content-Type-Options': 'nosniff',
    ...headers,
  });
  res.end(payload);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) { reject(new items.HttpError(413, 'body too large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      if (!size) return resolve({});
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
      catch { reject(new items.HttpError(400, 'invalid JSON')); }
    });
    req.on('error', reject);
  });
}

function authorized(req) {
  if (!ADMIN_TOKEN) return true;
  const m = /^Bearer (.+)$/.exec(req.headers.authorization || '');
  if (!m) return false;
  const a = crypto.createHash('sha256').update(m[1]).digest();
  const b = crypto.createHash('sha256').update(ADMIN_TOKEN).digest();
  return crypto.timingSafeEqual(a, b);
}

function serveStatic(req, res, pathname) {
  const rel = pathname === '/' ? 'index.html' : decodeURIComponent(pathname).replace(/^\/+/, '');
  const file = path.resolve(PUBLIC_DIR, rel);
  if (file !== PUBLIC_DIR && !file.startsWith(PUBLIC_DIR + path.sep)) return send(res, 404, 'not found');
  fs.readFile(file, (err, data) => {
    if (err) return send(res, 404, 'not found');
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(file)] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
      'X-Content-Type-Options': 'nosniff',
    });
    res.end(req.method === 'HEAD' ? undefined : data);
  });
}

function createServer(db) {
  return http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      const p = url.pathname;
      if (!p.startsWith('/api/')) {
        if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'method not allowed');
        return serveStatic(req, res, p);
      }
      const method = req.method;
      if (method !== 'GET' && !authorized(req)) {
        return send(res, 401, { error: 'unauthorized: missing or wrong token' }, { 'WWW-Authenticate': 'Bearer' });
      }
      let m;
      if (p === '/api/health' && method === 'GET') return send(res, 200, { ok: true, authRequired: !!ADMIN_TOKEN });
      if (p === '/api/items' && method === 'GET') return send(res, 200, items.listItems(db));
      if (p === '/api/items' && method === 'POST') return send(res, 201, items.createItem(db, await readBody(req)));
      if ((m = /^\/api\/items\/([\w-]+)$/.exec(p))) {
        if (method === 'PUT') return send(res, 200, items.updateItem(db, m[1], await readBody(req)));
        if (method === 'DELETE') { items.deleteItem(db, m[1]); return send(res, 204); }
      }
      if ((m = /^\/api\/items\/([\w-]+)\/(advance|complete)$/.exec(p)) && method === 'POST') {
        const fn = m[2] === 'advance' ? items.advanceItem : items.completeItem;
        return send(res, 200, fn(db, m[1]));
      }
      if (p === '/api/digest' && method === 'GET') return send(res, 200, digest.latestDigest(db));
      if (p === '/api/digest/run' && method === 'POST') return send(res, 200, digest.runDigest(db));
      return send(res, 404, { error: 'not found' });
    } catch (e) {
      if (e instanceof items.HttpError) return send(res, e.status, { error: e.message });
      console.error(e);
      return send(res, 500, { error: 'internal error' });
    }
  });
}

function start() {
  const db = openDb(DB_PATH);
  const seedPath = process.env.SEED_PATH || path.join(__dirname, 'seed', 'items.json');
  const seeded = seedOnce(db, seedPath, items.createItem);
  console.log(seeded.seeded ? `seeded ${seeded.count} items` : 'already seeded, skipping');
  digest.startScheduler(db);
  const server = createServer(db);
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Skeleton Crew on :${PORT} db=${DB_PATH} auth=${ADMIN_TOKEN ? 'on' : 'OFF (set ADMIN_TOKEN)'}`);
  });
  return server;
}

if (require.main === module) start();
module.exports = { createServer };
