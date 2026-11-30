'use strict';
const { formatDate, formatDeadline } = require('./digest');

function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

const SECTIONS = [
  { key: 'overdue', title: 'Overdue', hint: 'Deadline passed, still not finished', cls: 'overdue' },
  { key: 'due24h', title: 'Due in 24h', hint: 'Deadline within the next 24 hours', cls: 'soon' },
  { key: 'active', title: 'Active', hint: 'Everything else that is still open', cls: 'active' },
];

const CSS = `
:root{color-scheme:dark;--bg:#0e1116;--card:#161b22;--line:#262d38;--text:#e6edf3;--mute:#8b96a5;--red:#f85149;--orange:#f0883e;--slate:#7d8ea3}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--text);font:16px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif}
main{max-width:860px;margin:0 auto;padding:32px 16px 64px}
header h1{margin:0;font-size:1.6rem}
header p{margin:4px 0 0;color:var(--mute)}
.counts{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin:24px 0}
.count{background:var(--card);border:1px solid var(--line);border-radius:8px;padding:12px 14px}
.count b{display:block;font:700 1.8rem/1.1 ui-monospace,monospace}
.count span{color:var(--mute);font-size:.85rem}
.count.overdue b{color:var(--red)}.count.soon b{color:var(--orange)}
section{margin-top:28px}
section h2{margin:0;font-size:1.1rem;display:flex;gap:8px;align-items:baseline}
section h2 small{color:var(--mute);font-weight:400;font-size:.8rem}
ul{list-style:none;margin:10px 0 0;padding:0;display:grid;gap:8px}
li{background:var(--card);border:1px solid var(--line);border-left:4px solid var(--slate);border-radius:8px;padding:10px 14px}
section.overdue li{border-left-color:var(--red)}section.soon li{border-left-color:var(--orange)}
.title{font-weight:600}.title a{color:inherit}
.meta{display:flex;flex-wrap:wrap;gap:4px 16px;color:var(--mute);font-size:.88rem;margin-top:2px}
.tag{text-transform:capitalize}
.empty{color:var(--mute);margin:10px 0 0;font-size:.9rem}
footer{margin-top:40px;color:var(--mute);font-size:.8rem}
@media(max-width:560px){.counts{grid-template-columns:repeat(2,1fr)}}
`;

function layout(title, body) {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title><style>${CSS}</style></head>
<body><main>${body}</main></body></html>
`;
}

function renderItem(item) {
  const safeLink = /^https?:\/\//i.test(item.link || '') ? item.link : '';
  const title = safeLink
    ? `<a href="${esc(safeLink)}" rel="noopener noreferrer">${esc(item.title)}</a>`
    : esc(item.title);
  return `<li><div class="title">${title}</div><div class="meta">` +
    `<span class="tag">${esc(item.kind || 'unknown')}</span>` +
    `<span>${esc(item.platform || 'No platform')}</span>` +
    `<span>Prize: ${esc(item.prize || 'TBD')}</span>` +
    `<span>${esc(formatDeadline(item.deadline))}</span>` +
    `<span class="tag">${esc(item.status || '')}</span>` +
    `</div></li>`;
}

function renderPage({ groups, summary, now, boardUrl }) {
  const counts = [
    ['overdue', summary.overdue, 'Overdue'], ['soon', summary.due24h, 'Due in 24h'],
    ['active', summary.active, 'Active'], ['total', summary.total, 'Open total'],
  ].map(([cls, n, label]) => `<div class="count ${cls}"><b>${n}</b><span>${label}</span></div>`).join('');
  const sections = SECTIONS.map((s) => {
    const list = groups[s.key];
    const inner = list.length ? `<ul>${list.map(renderItem).join('')}</ul>` : '<p class="empty">Nothing here.</p>';
    return `<section class="${s.cls}"><h2>${s.title} (${list.length}) <small>${s.hint}</small></h2>${inner}</section>`;
  }).join('');
  return layout(`Skeleton Crew Daily Digest, ${formatDate(now)}`,
    `<header><h1>Skeleton Crew Daily Digest</h1><p>${esc(formatDate(now))}</p></header>` +
    `<div class="counts">${counts}</div>${sections}` +
    `<footer>Read-only. Data from ${esc(boardUrl)}. Times in WIB (UTC+7).</footer>`);
}

function renderError(message) {
  return layout('Skeleton Crew Daily Digest, unavailable',
    `<header><h1>Skeleton Crew Daily Digest</h1></header>` +
    `<p class="empty">The board is unreachable right now, so today's digest can't be built. Try again in a minute.</p>` +
    `<footer>${esc(message)}</footer>`);
}

module.exports = { esc, renderPage, renderError };
