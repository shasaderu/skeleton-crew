'use strict';
const crypto = require('node:crypto');
const { normalizeDeadline } = require('./time');

const KINDS = ['hackathon', 'bounty', 'onchain'];
const STATUSES = ['registered', 'building', 'submitted', 'waiting', 'active', 'parked', 'done', 'missed'];
const NEXT = {
  registered: 'building', building: 'submitted', submitted: 'waiting',
  waiting: 'done', active: 'done', parked: 'active',
};
const TEXT_FIELDS = ['platform', 'prize', 'nextAction', 'note', 'link'];
const MAX = { title: 200, platform: 100, prize: 100, nextAction: 500, note: 5000, link: 2000 };
const COLS = ['id', 'title', 'kind', 'platform', 'prize', 'deadline', 'status', 'nextAction', 'note', 'link', 'createdAt', 'updatedAt'];

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

// Validate a payload. With partial=true only supplied fields are checked and returned.
function validate(body, partial) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new HttpError(400, 'body must be a JSON object');
  const out = {};
  if (!partial || 'title' in body) {
    const t = typeof body.title === 'string' ? body.title.trim() : '';
    if (!t) throw new HttpError(400, 'title is required');
    if (t.length > MAX.title) throw new HttpError(400, `title must be at most ${MAX.title} characters`);
    out.title = t;
  }
  if (!partial || 'kind' in body) {
    if (!KINDS.includes(body.kind)) throw new HttpError(400, `kind must be one of: ${KINDS.join(', ')}`);
    out.kind = body.kind;
  }
  if (!partial || 'status' in body) {
    const s = body.status === undefined && !partial ? 'registered' : body.status;
    if (!STATUSES.includes(s)) throw new HttpError(400, `status must be one of: ${STATUSES.join(', ')}`);
    out.status = s;
  }
  if (!partial || 'deadline' in body) {
    try { out.deadline = normalizeDeadline(body.deadline); }
    catch (e) { throw new HttpError(400, e.message); }
  }
  for (const f of TEXT_FIELDS) {
    if (partial && !(f in body)) continue;
    const v = body[f] === undefined || body[f] === null ? '' : body[f];
    if (typeof v !== 'string') throw new HttpError(400, `${f} must be a string`);
    const s = v.trim();
    if (s.length > MAX[f]) throw new HttpError(400, `${f} must be at most ${MAX[f]} characters`);
    if (f === 'link' && s && !/^https?:\/\//i.test(s)) throw new HttpError(400, 'link must start with http:// or https://');
    out[f] = s;
  }
  return out;
}

// Validated row + INSERT statement. `offsetMs` keeps createdAt distinct (stable tie-break order for seeds).
function buildInsert(body, offsetMs = 0) {
  const v = validate(body, false);
  const now = new Date(Date.now() + offsetMs).toISOString();
  const row = { id: crypto.randomUUID(), ...v, createdAt: now, updatedAt: now };
  return {
    row,
    sql: `INSERT INTO items (${COLS.join(',')}) VALUES (${COLS.map(() => '?').join(',')})`,
    args: COLS.map((c) => row[c]),
  };
}

async function listItems(store) {
  const { rows } = await store.execute('SELECT * FROM items ORDER BY deadline IS NULL, deadline ASC, createdAt ASC');
  return rows;
}

async function getItem(store, id) {
  const { rows } = await store.execute('SELECT * FROM items WHERE id = ?', [id]);
  return rows[0] || null;
}

async function createItem(store, body) {
  const { row, sql, args } = buildInsert(body);
  await store.execute(sql, args);
  return row;
}

async function updateItem(store, id, body) {
  const existing = await getItem(store, id);
  if (!existing) throw new HttpError(404, 'item not found');
  const v = validate(body, true);
  const merged = { ...existing, ...v, id: existing.id, createdAt: existing.createdAt, updatedAt: new Date().toISOString() };
  const set = COLS.filter((c) => c !== 'id' && c !== 'createdAt');
  const r = await store.execute(`UPDATE items SET ${set.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`,
    [...set.map((c) => merged[c]), id]);
  if (!r.changes) throw new HttpError(404, 'item not found');
  return merged;
}

async function deleteItem(store, id) {
  const r = await store.execute('DELETE FROM items WHERE id = ?', [id]);
  if (!r.changes) throw new HttpError(404, 'item not found');
}

async function advanceItem(store, id) {
  const it = await getItem(store, id);
  if (!it) throw new HttpError(404, 'item not found');
  const next = NEXT[it.status];
  if (!next) throw new HttpError(409, `no next status after "${it.status}"`);
  return updateItem(store, id, { status: next });
}

function completeItem(store, id) { return updateItem(store, id, { status: 'done' }); }

module.exports = {
  KINDS, STATUSES, NEXT, HttpError, validate, buildInsert,
  listItems, getItem, createItem, updateItem, deleteItem, advanceItem, completeItem,
};
