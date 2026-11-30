'use strict';
// `npm run build`: no bundling is needed, so the build is a gate. It fails on syntax errors,
// invalid seed data or malformed deploy config.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { validate } = require('../src/items');

const root = path.join(__dirname, '..');
let failed = 0;
const ok = (m) => console.log(`ok    ${m}`);
const fail = (m) => { failed++; console.error(`FAIL  ${m}`); };

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    if (['node_modules', '.git', 'data', '.vercel'].includes(d.name)) return [];
    const p = path.join(dir, d.name);
    return d.isDirectory() ? walk(p) : p.endsWith('.js') ? [p] : [];
  });
}

// 1. Syntax. public/ holds browser ES modules, so check those as .mjs.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sc-check-'));
for (const file of walk(root)) {
  const rel = path.relative(root, file);
  let target = file;
  if (rel.startsWith(`public${path.sep}`)) {
    target = path.join(tmp, rel.replace(/[\\/]/g, '_') + '.mjs');
    fs.copyFileSync(file, target);
  }
  try { execFileSync(process.execPath, ['--check', target], { stdio: 'pipe' }); ok(`syntax ${rel}`); }
  catch (e) { fail(`syntax ${rel}\n${e.stderr}`); }
}
fs.rmSync(tmp, { recursive: true, force: true });

// 2. Seed data passes the same validation as the API.
try {
  const seed = JSON.parse(fs.readFileSync(path.join(root, 'seed', 'items.json'), 'utf8'));
  if (!Array.isArray(seed)) throw new Error('not an array');
  seed.forEach((row, i) => {
    try { validate(row, false); } catch (e) { throw new Error(`item ${i + 1} (${row.title}): ${e.message}`); }
  });
  ok(`seed/items.json: ${seed.length} valid items`);
} catch (e) { fail(`seed/items.json: ${e.message}`); }

// 3. Deploy config parses and the files it references exist.
try {
  const v = JSON.parse(fs.readFileSync(path.join(root, 'vercel.json'), 'utf8'));
  if (!fs.existsSync(path.join(root, v.outputDirectory, 'index.html'))) throw new Error('outputDirectory has no index.html');
  for (const c of v.crons || []) if (!c.path || !c.schedule) throw new Error('cron entry missing path/schedule');
  ok('vercel.json');
} catch (e) { fail(`vercel.json: ${e.message}`); }
for (const f of ['Dockerfile', 'render.yaml', 'api/index.js', 'public/index.html']) {
  if (fs.existsSync(path.join(root, f))) ok(`exists ${f}`); else fail(`missing ${f}`);
}

if (failed) { console.error(`\nbuild check failed: ${failed} problem(s)`); process.exit(1); }
console.log('\nbuild check passed');
