'use strict';
// Request handler shared by the long-running server (server.js) and the Vercel function (api/index.js).
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const items = require('./items');
const digest = require('./digest');

const PUBLIC_DIR = path.join(__dirname, '..', 'public');
const MAX_BODY = 64 * 1024;
const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.png': 'image/png',
};

function send(res, status, body, headers = {}) {
  const isObj = body !== null && typeof body === 'object';
  const payload = status === 204 ? '' : isObj || body === null ? JSON.stringify(body) : String(body);
  res.writeHead(status, {
    'Content-Type': isObj || body === null ? 'application/json; charset=utf-8' : 'text/plain; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...headers,
  });
  res.end(payload);
}

function parseJson(text) {
  if (!text) return {};
  try { return JSON.parse(text); } catch { throw new items.HttpError(400, 'invalid JSON'); }
}

function readBody(req) {
  // Vercel's Node helpers may have pre-parsed the body; use it if present.
  if (Object.getOwnPropertyDescriptor(req, 'body')) {
    const b = req.body;
    if (b === undefined || b === null || b === '') return Promise.resolve({});
    if (Buffer.isBuffer(b) || typeof b === 'string') return Promise.resolve(parseJson(b.toString('utf8')));
    return Promise.resolve(b);
  }
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) { reject(new items.HttpError(413, 'body too large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => { try { resolve(parseJson(Buffer.concat(chunks).toString('utf8'))); } catch (e) { reject(e); } });
    req.on('error', reject);
  });
}

function bearerMatches(req, secret) {
  if (!secret) return false;
  const m = /^Bearer (.+)$/.exec(req.headers.authorization || '');
  if (!m) return false;
  const a = crypto.createHash('sha256').update(m[1]).digest();
  const b = crypto.createHash('sha256').update(secret).digest();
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

/**
 * @param {() => Promise<object>} getStore resolves to an initialized store
 * @param {{adminToken?: string, cronSecret?: string, requireToken?: boolean}} opts
 *   requireToken: refuse writes when no adminToken is configured (production default).
 */
function createHandler(getStore, opts = {}) {
  const { adminToken = '', cronSecret = '', requireToken = false } = opts;
  return async function handler(req, res) {
    try {
      const url = new URL(req.url, 'http://localhost');
      const p = url.pathname;
      const method = req.method;
      if (!p.startsWith('/api/')) {
        if (method !== 'GET' && method !== 'HEAD') return send(res, 405, 'method not allowed');
        return serveStatic(req, res, p);
      }
      if (p === '/api/health' && method === 'GET') {
        return send(res, 200, { ok: true, authRequired: !!adminToken || requireToken });
      }

      // Vercel Cron sends GET with "Authorization: Bearer $CRON_SECRET".
      if (p === '/api/cron/digest' && method === 'GET') {
        if (!cronSecret) return send(res, 503, { error: 'CRON_SECRET is not configured' });
        if (!bearerMatches(req, cronSecret)) return send(res, 401, { error: 'unauthorized' });
        return send(res, 200, await digest.runDigest(await getStore()));
      }

      if (method !== 'GET') {
        if (!adminToken && requireToken) {
          return send(res, 503, { error: 'writes disabled: set ADMIN_TOKEN on the server' });
        }
        if (adminToken && !bearerMatches(req, adminToken)) {
          return send(res, 401, { error: 'unauthorized: missing or wrong token' }, { 'WWW-Authenticate': 'Bearer' });
        }
      }

      const store = await getStore();
      let m;
      if (p === '/api/items' && method === 'GET') return send(res, 200, await items.listItems(store));
      if (p === '/api/items' && method === 'POST') return send(res, 201, await items.createItem(store, await readBody(req)));
      if ((m = /^\/api\/items\/([\w-]+)$/.exec(p))) {
        if (method === 'PUT') return send(res, 200, await items.updateItem(store, m[1], await readBody(req)));
        if (method === 'DELETE') { await items.deleteItem(store, m[1]); return send(res, 204); }
      }
      if ((m = /^\/api\/items\/([\w-]+)\/(advance|complete)$/.exec(p)) && method === 'POST') {
        const fn = m[2] === 'advance' ? items.advanceItem : items.completeItem;
        return send(res, 200, await fn(store, m[1]));
      }
      if (p === '/api/digest' && method === 'GET') return send(res, 200, await digest.latestDigest(store));
      if (p === '/api/digest/run' && method === 'POST') return send(res, 200, await digest.runDigest(store));
      return send(res, 404, { error: 'not found' });
    } catch (e) {
      if (e instanceof items.HttpError) return send(res, e.status, { error: e.message });
      console.error(e);
      return send(res, 500, { error: 'internal error' });
    }
  };
}

module.exports = { createHandler };
