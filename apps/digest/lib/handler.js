'use strict';
const { boardUrl, fetchItems } = require('./board');
const { groupItems, summarize } = require('./digest');
const { renderPage, renderError } = require('./render');

const SECURITY_HEADERS = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'",
};

// opts: { env, fetchFn, now } are injectable for tests.
function createHandler(opts = {}) {
  return async function handler(req, res) {
    const send = (status, type, body, extra = {}) => {
      res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store', ...SECURITY_HEADERS, ...extra });
      res.end(req.method === 'HEAD' ? undefined : body);
    };
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      return send(405, 'text/plain; charset=utf-8', 'Method Not Allowed', { allow: 'GET, HEAD' });
    }
    const path = new URL(req.url, 'http://x').pathname;
    if (path === '/healthz') return send(200, 'application/json; charset=utf-8', '{"ok":true}');
    if (path !== '/' && path !== '/index.html') return send(404, 'text/plain; charset=utf-8', 'Not Found');
    const base = boardUrl(opts.env || process.env);
    try {
      const items = await fetchItems(base, opts.fetchFn || fetch);
      const now = opts.now ? opts.now() : Date.now();
      const groups = groupItems(items, now);
      return send(200, 'text/html; charset=utf-8', renderPage({ groups, summary: summarize(groups), now, boardUrl: base }));
    } catch (e) {
      console.error('digest: board fetch failed:', e.message);
      return send(502, 'text/html; charset=utf-8', renderError(`Board API error: ${e.message}`));
    }
  };
}

module.exports = { createHandler };
