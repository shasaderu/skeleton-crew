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

function listItems(db) {
  return db.prepare('SELECT * FROM items ORDER BY deadline IS NULL, deadline ASC, createdAt ASC').all()
    .map((r) => ({ ...r }));
}

function getItem(db, id) {
  const r = db.prepare('SELECT * FROM items WHERE id = ?').get(id);
  return r ? { ...r } : null;
}

function createItem(db, body) {
  const v = validate(body, false);
  const now = new Date().toISOString();
  const row = {
    id: crypto.randomUUID(), title: v.title, kind: v.kind, platform: v.platform, prize: v.prize,
    deadline: v.deadline, status: v.status, nextAction: v.nextAction, note: v.note, link: v.link,
    createdAt: now, updatedAt: now,
  };
  db.prepare(`INSERT INTO items (id,title,kind,platform,prize,deadline,status,nextAction,note,link,createdAt,updatedAt)
    VALUES (@id,@title,@kind,@platform,@prize,@deadline,@status,@nextAction,@note,@link,@createdAt,@updatedAt)`).run(row);
  return row;
}

function updateItem(db, id, body) {
  const existing = getItem(db, id);
  if (!existing) throw new HttpError(404, 'item not found');
  const v = validate(body, true);
  const merged = { ...existing, ...v, updatedAt: new Date().toISOString() };
  db.prepare(`UPDATE items SET title=@title,kind=@kind,platform=@platform,prize=@prize,deadline=@deadline,
    status=@status,nextAction=@nextAction,note=@note,link=@link,updatedAt=@updatedAt WHERE id=@id`).run({
    id: merged.id, title: merged.title, kind: merged.kind, platform: merged.platform, prize: merged.prize,
    deadline: merged.deadline, status: merged.status, nextAction: merged.nextAction, note: merged.note,
    link: merged.link, updatedAt: merged.updatedAt,
  });
  return merged;
}

function deleteItem(db, id) {
  const r = db.prepare('DELETE FROM items WHERE id = ?').run(id);
  if (!r.changes) throw new HttpError(404, 'item not found');
}

function advanceItem(db, id) {
  const it = getItem(db, id);
  if (!it) throw new HttpError(404, 'item not found');
  const next = NEXT[it.status];
  if (!next) throw new HttpError(409, `no next status after "${it.status}"`);
  return updateItem(db, id, { status: next });
}

function completeItem(db, id) { return updateItem(db, id, { status: 'done' }); }

module.exports = { KINDS, STATUSES, NEXT, HttpError, validate, listItems, getItem, createItem, updateItem, deleteItem, advanceItem, completeItem };
