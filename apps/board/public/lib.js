// Pure logic shared by the UI. Server-side twin: src/digest.js (keep in sync).
export const KINDS = ['hackathon', 'bounty', 'onchain'];
export const STATUSES = ['registered', 'building', 'submitted', 'waiting', 'active', 'parked', 'done', 'missed'];
export const NEXT = { registered: 'building', building: 'submitted', submitted: 'waiting', waiting: 'done', active: 'done', parked: 'active' };
export const CLOSED = ['done', 'missed'];
export const LIVE_STATUSES = ['registered', 'building', 'active'];
const H = 3600e3;

export const isOpen = (i) => !CLOSED.includes(i.status);
const t = (i) => Date.parse(i.deadline);

// done | muted | none | overdue | critical (<=24h) | urgent (<=72h) | normal
export function classify(i, now) {
  if (CLOSED.includes(i.status)) return 'done';
  if (!LIVE_STATUSES.includes(i.status)) return 'muted';
  if (!i.deadline) return 'none';
  const left = t(i) - now;
  if (left < 0) return 'overdue';
  if (left <= 24 * H) return 'critical';
  if (left <= 72 * H) return 'urgent';
  return 'normal';
}

export function countdown(deadline, now) {
  if (!deadline) return '—';
  let ms = Date.parse(deadline) - now;
  const neg = ms < 0;
  if (neg) ms = -ms;
  const m = Math.floor(ms / 60000);
  const d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60), mm = m % 60;
  const s = m >= 1440 ? `${d}d ${h}h` : m >= 60 ? `${h}h ${mm}m` : `${mm}m`;
  return neg ? `-${s}` : s;
}

export function summarize(items, now) {
  const open = items.filter(isOpen);
  const cls = (i) => classify(i, now);
  const upcoming = open.filter((i) => i.deadline && t(i) >= now).sort((a, b) => t(a) - t(b));
  return {
    open: open.length,
    urgent: items.filter((i) => ['critical', 'urgent'].includes(cls(i))).length,
    overdue: items.filter((i) => cls(i) === 'overdue').length,
    nearest: upcoming[0] || null,
  };
}

export function applyFilters(items, kind, status) {
  return items.filter((i) =>
    (kind === 'all' || i.kind === kind) &&
    (status === 'all' || (status === 'open' ? isOpen(i) : i.status === status)));
}

// Same ordering as the server: deadline asc, nulls last, then createdAt.
export function sortItems(items) {
  return [...items].sort((a, b) => {
    if (!a.deadline !== !b.deadline) return a.deadline ? -1 : 1;
    if (a.deadline && t(a) !== t(b)) return t(a) - t(b);
    return a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0;
  });
}

// WIB helpers for the datetime-local input.
export function toWibInput(iso) { return iso ? iso.slice(0, 16) : ''; }
export function fmtDeadline(iso) {
  if (!iso) return 'no deadline';
  const d = new Date(Date.parse(iso) + 7 * H);
  const mon = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][d.getUTCMonth()];
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getUTCDate()} ${mon} ${d.getUTCFullYear()} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())} WIB`;
}
