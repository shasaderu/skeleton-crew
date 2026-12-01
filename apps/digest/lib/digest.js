'use strict';
const WIB_MS = 7 * 3600 * 1000;
const DAY_MS = 24 * 3600 * 1000;
const CLOSED = ['done', 'missed'];
const LIVE = ['registered', 'building', 'active'];

function deadlineMs(item) {
  if (!item.deadline) return null;
  const t = Date.parse(item.deadline);
  return Number.isNaN(t) ? null : t;
}

function byDeadline(a, b) {
  const ta = deadlineMs(a), tb = deadlineMs(b);
  if (ta === null && tb === null) return String(a.title).localeCompare(String(b.title));
  if (ta === null) return 1;
  if (tb === null) return -1;
  return ta - tb || String(a.title).localeCompare(String(b.title));
}

function groupItems(items, now = Date.now()) {
  const groups = { overdue: [], due24h: [], active: [] };
  for (const item of items) {
    if (CLOSED.includes(item.status)) continue;
    const t = deadlineMs(item);
    if (LIVE.includes(item.status) && t !== null && t < now) groups.overdue.push(item);
    else if (LIVE.includes(item.status) && t !== null && t - now <= DAY_MS) groups.due24h.push(item);
    else groups.active.push(item);
  }
  for (const k of Object.keys(groups)) groups[k].sort(byDeadline);
  return groups;
}

function summarize(groups) {
  const overdue = groups.overdue.length, due24h = groups.due24h.length, active = groups.active.length;
  return { overdue, due24h, active, total: overdue + due24h + active };
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const pad = (n) => String(n).padStart(2, '0');

// "Monday, 30 Nov 2026" in WIB
function formatDate(ms) {
  const d = new Date(ms + WIB_MS);
  return `${DAYS[d.getUTCDay()]}, ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

// "5 Dec 2026, 05:00 WIB" or "No deadline"
function formatDeadline(iso) {
  const t = iso ? Date.parse(iso) : NaN;
  if (Number.isNaN(t)) return 'No deadline';
  const d = new Date(t + WIB_MS);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}, ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())} WIB`;
}

module.exports = { groupItems, summarize, formatDate, formatDeadline, deadlineMs };
