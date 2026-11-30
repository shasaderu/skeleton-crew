'use strict';
// Drives headless Chrome over CDP (no deps). Used for the task-11 desktop/mobile check.
// Usage: node scripts/browser-check.js <url> <outDir>
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const [url, outDir] = [process.argv[2], process.argv[3]];
const PORT = 9333;
fs.mkdirSync(outDir, { recursive: true });
const profile = fs.mkdtempSync('/tmp/chrome-prof-');
const chrome = spawn(process.env.CHROME_BIN || 'chrome', [
  '--headless=new', '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage', '--hide-scrollbars',
  '--disable-background-networking', '--disable-component-update', `--user-data-dir=${profile}`,
  `--remote-debugging-port=${PORT}`, 'about:blank',
], { stdio: 'ignore' });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitForTarget() {
  for (let i = 0; i < 60; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json();
      const page = list.find((t) => t.type === 'page');
      if (page) return page.webSocketDebuggerUrl;
    } catch { /* not up yet */ }
    await sleep(500);
  }
  throw new Error('chrome did not expose a debugging target');
}

(async () => {
  const ws = new WebSocket(await waitForTarget());
  await new Promise((r) => (ws.onopen = r));
  let id = 0; const pending = new Map(); const logs = [];
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); }
    if (d.method === 'Runtime.exceptionThrown') logs.push('EXC ' + d.params.exceptionDetails.text + ' ' + (d.params.exceptionDetails.exception?.description || ''));
    if (d.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(d.params.type)) logs.push(d.params.type + ' ' + d.params.args.map((a) => a.value ?? a.description).join(' '));
  };
  const send = (method, params = {}) => new Promise((res, rej) => {
    const i = ++id; pending.set(i, (d) => (d.error ? rej(new Error(d.error.message)) : res(d.result)));
    ws.send(JSON.stringify({ id: i, method, params }));
  });
  const evalJs = async (expr) => (await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true })).result.value;
  const shot = async (name, w, h) => {
    await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: w < 600 });
    await sleep(400);
    const { data } = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
    fs.writeFileSync(path.join(outDir, name), Buffer.from(data, 'base64'));
  };

  await send('Runtime.enable'); await send('Page.enable');
  await send('Page.navigate', { url });
  for (let i = 0; i < 40 && !(await evalJs('document.querySelectorAll(".row.item").length')); i++) await sleep(250);

  const report = {};
  report.summary = await evalJs(`(()=>{const t=(i)=>document.getElementById(i).textContent;return {open:t('s-open'),urgent:t('s-urgent'),nearest:t('s-nearest'),overdue:t('s-overdue')}})()`);
  report.rows = await evalJs('document.querySelectorAll(".row.item").length');
  report.classes = await evalJs(`[...document.querySelectorAll(".row.item")].map(r=>r.className.match(/c-\\w+/)[0]).join(",")`);
  report.firstCountdowns = await evalJs(`[...document.querySelectorAll(".row.item .count")].slice(0,4).map(e=>e.textContent)`);
  report.stripChips = await evalJs('document.querySelectorAll(".chip").length');
  report.count = await evalJs('document.getElementById("count").textContent');
  report.digest = await evalJs('document.getElementById("digest").textContent');
  await shot('desktop.png', 1366, 900);
  report.desktopOverflow = await evalJs('document.documentElement.scrollWidth > document.documentElement.clientWidth');
  await shot('tablet.png', 900, 900);
  report.tabletOverflow = await evalJs('document.documentElement.scrollWidth > document.documentElement.clientWidth');
  await shot('mobile.png', 390, 844);
  report.mobileOverflow = await evalJs('document.documentElement.scrollWidth > document.documentElement.clientWidth');

  // interaction: filter by kind=onchain, status=all
  await evalJs(`document.querySelector('#f-kind [data-k="onchain"]').click()`);
  report.onchainRows = await evalJs('document.querySelectorAll(".row.item").length');
  await evalJs(`document.querySelector('#f-kind [data-k="all"]').click()`);
  // advance first non-disabled row & confirm status text changes
  report.advance = await evalJs(`(async()=>{const r=document.querySelector('.row.item .adv:not(:disabled)');const title=r.closest('.row').querySelector('.title').firstChild.textContent;const before=r.closest('.row').querySelector('.pill').textContent;r.click();await new Promise(x=>setTimeout(x,800));const row=[...document.querySelectorAll('.row.item')].find(x=>x.querySelector('.title').firstChild.textContent===title);return {title,before,after:row.querySelector('.pill').textContent}})()`);
  // open add dialog
  await evalJs('document.getElementById("add").click()');
  report.dialogOpen = await evalJs('document.getElementById("dlg").open');
  await shot('dialog.png', 390, 844);
  report.consoleProblems = logs;
  console.log(JSON.stringify(report, null, 2));
  ws.close(); chrome.kill('SIGKILL'); process.exit(0);
})().catch((e) => { console.error('browser-check failed:', e.message); chrome.kill('SIGKILL'); process.exit(1); });
