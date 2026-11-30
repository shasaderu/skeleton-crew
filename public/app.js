import {
  KINDS, STATUSES, NEXT, classify, countdown, summarize, applyFilters, sortItems,
  toWibInput, fmtDeadline,
} from './lib.js';

const $ = (id) => document.getElementById(id);
const state = { items: [], kind: 'all', status: 'open', editingId: null };
let token = localStorage.getItem('sc_token') || '';

// ---------- DOM helper (text only, never innerHTML) ----------
function el(tag, props = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') n.className = v;
    else if (k === 'text') n.textContent = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else n.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids) if (c) n.append(c);
  return n;
}

// Inline SVG icons: no dependency on emoji/symbol fonts being installed.
const ICONS = {
  arrow: 'M5 12h14M13 6l6 6-6 6',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  edit: 'M4 20h4L19 9l-4-4L4 16v4zM14 6l4 4',
  trash: 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3',
};
function icon(name) {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', 'ico');
  const path = document.createElementNS(NS, 'path');
  path.setAttribute('d', ICONS[name]);
  svg.append(path);
  return svg;
}

// ---------- API ----------
async function api(method, path, body, retried = false) {
  const res = await fetch(path, {
    method,
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 401 && !retried) {
    const t = prompt('This board is protected. Enter the admin token:');
    if (t) {
      token = t.trim();
      localStorage.setItem('sc_token', token);
      return api(method, path, body, true);
    }
  }
  if (res.status === 401) localStorage.removeItem('sc_token');
  if (res.status === 204) return null;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `request failed (${res.status})`);
  return data;
}

function showError(msg) {
  const e = $('err');
  e.textContent = msg || '';
  e.hidden = !msg;
}

async function act(fn) {
  try { showError(''); await fn(); render(); }
  catch (e) { showError(e.message); }
}

function upsert(item) {
  const i = state.items.findIndex((x) => x.id === item.id);
  if (i >= 0) state.items[i] = item; else state.items.push(item);
}

// ---------- Rendering ----------
function rowFor(it, now) {
  const cls = classify(it, now);
  const next = NEXT[it.status];
  const title = it.link
    ? el('a', { href: it.link, target: '_blank', rel: 'noopener noreferrer', text: it.title })
    : el('span', { text: it.title });
  return el('div', { class: `row item c-${cls} k-${it.kind}`, role: 'row' },
    el('div', { class: 'cell cd' },
      el('b', { class: 'mono count', text: countdown(it.deadline, now) }),
      el('small', { class: 'muted', text: fmtDeadline(it.deadline) })),
    el('div', { class: 'cell title' }, title, it.note ? el('small', { class: 'muted note', text: it.note }) : null),
    el('div', { class: 'cell' }, el('span', { class: `kind kind-${it.kind}`, text: it.kind })),
    el('div', { class: 'cell plat', text: it.platform, title: it.platform }),
    el('div', { class: 'cell prize mono', text: it.prize }),
    el('div', { class: 'cell' }, el('span', { class: `pill st-${it.status}`, text: it.status })),
    el('div', { class: 'cell next', text: it.nextAction }),
    el('div', { class: 'cell acts' },
      el('button', {
        class: 'btn adv', disabled: !next, title: next ? `Advance to ${next}` : 'No next status',
        'aria-label': next ? `Advance to ${next}` : 'No next status',
        onclick: () => act(async () => upsert(await api('POST', `/api/items/${it.id}/advance`))),
      }, next ? icon('arrow') : null, el('span', { text: next || 'final' })),
      el('button', {
        class: 'icon ok', title: 'Complete', 'aria-label': 'Complete', disabled: it.status === 'done',
        onclick: () => act(async () => upsert(await api('POST', `/api/items/${it.id}/complete`))),
      }, icon('check')),
      el('button', { class: 'icon', title: 'Edit', 'aria-label': 'Edit', onclick: () => openDialog(it) }, icon('edit')),
      el('button', {
        class: 'icon danger', title: 'Delete', 'aria-label': 'Delete',
        onclick: () => {
          if (!confirm(`Delete "${it.title}"?`)) return;
          act(async () => { await api('DELETE', `/api/items/${it.id}`); state.items = state.items.filter((x) => x.id !== it.id); });
        },
      }, icon('trash'))));
}

function renderSummary(now) {
  const s = summarize(state.items, now);
  $('s-open').textContent = s.open;
  $('s-urgent').textContent = s.urgent;
  $('s-overdue').textContent = s.overdue;
  const n = $('s-nearest');
  n.textContent = s.nearest ? `${countdown(s.nearest.deadline, now)} · ${s.nearest.title}` : 'none';
  document.querySelector('.s-urgent').classList.toggle('hot', s.urgent > 0);
  document.querySelector('.s-overdue').classList.toggle('hot', s.overdue > 0);
}

function renderStrip(now) {
  const hot = state.items
    .filter((i) => ['overdue', 'critical', 'urgent'].includes(classify(i, now)))
    .sort((a, b) => {
      const ao = classify(a, now) === 'overdue', bo = classify(b, now) === 'overdue';
      return ao !== bo ? (ao ? -1 : 1) : Date.parse(a.deadline) - Date.parse(b.deadline);
    });
  const strip = $('strip');
  strip.hidden = hot.length === 0;
  strip.replaceChildren(
    el('span', { class: 'strip-h', text: 'URGENT' }),
    ...hot.map((i) => el('button', {
      class: `chip c-${classify(i, now)}`,
      title: i.nextAction || i.title,
      onclick: () => openDialog(i),
    }, el('b', { class: 'mono', text: countdown(i.deadline, now) }), el('span', { text: ` ${i.title}` }))));
}

function render() {
  const now = Date.now();
  renderSummary(now);
  renderStrip(now);
  const shown = sortItems(applyFilters(state.items, state.kind, state.status));
  $('rows').replaceChildren(...shown.map((i) => rowFor(i, now)));
  $('empty').hidden = shown.length > 0;
  $('count').textContent = `${shown.length}/${state.items.length} shown`;
  $('clock').textContent = new Date(now + 7 * 3600e3).toISOString().slice(0, 16).replace('T', ' ') + ' WIB';
}

// ---------- Filters ----------
function buildFilters() {
  const seg = $('f-kind');
  for (const k of ['all', ...KINDS]) {
    seg.append(el('button', {
      class: `seg-btn${k === state.kind ? ' on' : ''}`, 'data-k': k, text: k,
      onclick: () => {
        state.kind = k;
        seg.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.k === k));
        render();
      },
    }));
  }
  const sel = $('f-status');
  for (const s of ['open', 'all', ...STATUSES]) sel.append(el('option', { value: s, text: s }));
  sel.value = state.status;
  sel.addEventListener('change', () => { state.status = sel.value; render(); });
}

// ---------- Dialog ----------
const form = $('form');
function openDialog(it) {
  state.editingId = it ? it.id : null;
  $('dlg-title').textContent = it ? 'Edit item' : 'Add item';
  $('form-err').hidden = true;
  form.reset();
  const v = it || { kind: 'hackathon', status: 'registered' };
  for (const f of ['title', 'kind', 'status', 'platform', 'prize', 'nextAction', 'link', 'note']) form.elements[f].value = v[f] || '';
  form.elements.deadline.value = toWibInput(v.deadline);
  $('dlg').showModal();
}

function buildForm() {
  for (const k of KINDS) form.elements.kind.append(el('option', { value: k, text: k }));
  for (const s of STATUSES) form.elements.status.append(el('option', { value: s, text: s }));
  $('add').addEventListener('click', () => openDialog(null));
  $('cancel').addEventListener('click', () => $('dlg').close());
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const body = Object.fromEntries(new FormData(form).entries());
    body.deadline = body.deadline || null; // sent without offset; server treats it as WIB
    try {
      const saved = state.editingId
        ? await api('PUT', `/api/items/${state.editingId}`, body)
        : await api('POST', '/api/items', body);
      upsert(saved);
      $('dlg').close();
      render();
    } catch (e) {
      $('form-err').textContent = e.message;
      $('form-err').hidden = false;
    }
  });
}

// ---------- Digest ----------
async function loadDigest() {
  try {
    const d = await api('GET', '/api/digest');
    $('digest').textContent = d
      ? `daily digest ${fmtDeadline(d.computedAt)} · open ${d.openCount} · urgent ${d.urgentCount} · overdue ${d.overdueCount}`
      : 'daily digest: not computed yet';
  } catch { /* non-critical */ }
}

// ---------- Boot ----------
async function boot() {
  buildFilters();
  buildForm();
  try {
    state.items = await api('GET', '/api/items');
  } catch (e) { showError(`Could not load items: ${e.message}`); }
  render();
  loadDigest();
  setInterval(render, 30000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) render(); });
}
boot();
