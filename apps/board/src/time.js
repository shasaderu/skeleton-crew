'use strict';
// All deadlines are stored as ISO 8601 strings with a fixed +07:00 (WIB) offset.
const WIB_MS = 7 * 3600 * 1000;
const HAS_OFFSET = /(Z|[+-]\d{2}:?\d{2})$/i;

function pad(n) { return String(n).padStart(2, '0'); }

// Format epoch ms as WIB ISO string, e.g. 2026-12-01T23:59:00+07:00
function toWibIso(ms) {
  const d = new Date(ms + WIB_MS);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}` +
    `T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}+07:00`;
}

// Returns normalized WIB ISO string, null for empty input, or throws RangeError.
function normalizeDeadline(input) {
  if (input === null || input === undefined) return null;
  const s = String(input).trim();
  if (!s) return null;
  let str = s;
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) str = `${s}T23:59:00+07:00`;       // date only: end of day WIB
  else if (!HAS_OFFSET.test(s)) str = `${s.length === 16 ? s + ':00' : s}+07:00`; // no offset: WIB
  const ms = Date.parse(str);
  if (Number.isNaN(ms)) throw new RangeError('deadline must be a valid ISO 8601 date');
  return toWibIso(ms);
}

function wibDay(ms) { return toWibIso(ms).slice(0, 10); }

// Next 00:05 WIB strictly after `now` (epoch ms).
function nextDigestAt(now = Date.now()) {
  const startOfWibDay = Math.floor((now + WIB_MS) / 86400000) * 86400000 - WIB_MS;
  let t = startOfWibDay + 5 * 60000;
  if (t <= now) t += 86400000;
  return t;
}

module.exports = { toWibIso, normalizeDeadline, wibDay, nextDigestAt };
