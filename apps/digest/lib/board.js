'use strict';
const DEFAULT_BOARD_API_URL = 'https://skeleton-crew-eight.vercel.app';

function boardUrl(env = process.env) {
  return (env.BOARD_API_URL || DEFAULT_BOARD_API_URL).trim().replace(/\/+$/, '');
}

// Fetches the public item list from the board. Throws on network error, timeout, non-200 or bad body.
async function fetchItems(baseUrl, fetchFn = fetch, timeoutMs = 5000) {
  const res = await fetchFn(`${baseUrl}/api/items`, {
    headers: { accept: 'application/json' },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`board API returned HTTP ${res.status}`);
  let body;
  try { body = await res.json(); } catch { throw new Error('board API returned invalid JSON'); }
  if (!Array.isArray(body)) throw new Error('board API returned an unexpected shape');
  return body.filter((i) => i && typeof i === 'object' && typeof i.title === 'string');
}

module.exports = { DEFAULT_BOARD_API_URL, boardUrl, fetchItems };
