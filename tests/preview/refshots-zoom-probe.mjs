// Probe (Dec 25 run 2): on iPhone 13 WebKit, open Amara's Reference shots, list the pack's items by set,
// measure every form field's computed font-size, find elements wider than the viewport, and focus the note field
// to see whether the page zooms (visualViewport.scale). node tests/preview/refshots-zoom-probe.mjs [site] [outDir]
import fs from 'node:fs';
import { EMAIL, PASSWORD } from './demo-account.mjs';
const pw = await import('/home/sprite/alterwords-dev/node_modules/playwright/index.mjs');
const SITE = process.argv[2] || 'https://ginjah-x--packs-preview-epy9qmnr.web.app';
const OUT = process.argv[3] || '/tmp/zoom-probe';
fs.mkdirSync(OUT, { recursive: true });
const S = JSON.parse(fs.readFileSync('/tmp/packs-seed.json', 'utf8'));
const TOKEN = '/home/sprite/release-backup-20261212-packs-preview/appcheck-debug-token.secret';
const b = await pw.webkit.launch();
const ctx = await b.newContext({ ...pw.devices['iPhone 13'], colorScheme: 'dark' });
await ctx.addInitScript((t) => { self.FIREBASE_APPCHECK_DEBUG_TOKEN = t; }, fs.readFileSync(TOKEN, 'utf8').trim());
const p = await ctx.newPage();
await p.goto(SITE + '/', { waitUntil: 'load' });
await p.waitForTimeout(1200);
await p.click('#gridBtn');
await p.click('#modalProfileBtn');
await p.waitForSelector('#ownerEmailInput', { state: 'visible', timeout: 15000 });
await p.fill('#ownerEmailInput', EMAIL);
await p.fill('#ownerPasswordInput', PASSWORD);
await p.click('#ownerSubmitBtn');
await p.waitForURL('**/dashboard.html**', { timeout: 25000 }).catch(() => {});
await p.goto(`${SITE}/packs/edit/${S.amara}#shots`, { waitUntil: 'load' });
await p.waitForTimeout(4000);
const info = await p.evaluate(async () => {
  const vw = window.innerWidth;
  const fields = [...document.querySelectorAll('input, select, textarea')].filter((e) => e.offsetParent).map((e) => ({ id: e.id || e.className, tag: e.tagName, fs: getComputedStyle(e).fontSize }));
  const wide = [...document.querySelectorAll('body *')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.right > vw + 1; }).slice(0, 15).map((e) => ({ tag: e.tagName, id: e.id, cls: String(e.className).slice(0, 60), right: Math.round(e.getBoundingClientRect().right) }));
  const srcs = [...document.querySelectorAll('#pkSrcGrid [data-src]')].map((e) => ({ id: e.dataset.src, on: e.classList.contains('on') }));
  return { vw, scrollW: document.documentElement.scrollWidth, scale: visualViewport.scale, fields, wide, srcs, meta: document.querySelector('meta[name=viewport]').content };
});
fs.writeFileSync(`${OUT}/info.json`, JSON.stringify(info, null, 1));
await p.screenshot({ path: `${OUT}/shots-before.png`, fullPage: true });
for (const sel of ['#pkNote', '#pkTplSel']) {
  if (!(await p.$(sel))) continue;
  await p.tap(sel).catch(() => {});
  await p.waitForTimeout(900);
  const sc = await p.evaluate(() => ({ scale: visualViewport.scale, w: visualViewport.width }));
  info[`focus ${sel}`] = sc;
  await p.screenshot({ path: `${OUT}/focus-${sel.slice(1)}.png` });
  await p.evaluate(() => document.activeElement && document.activeElement.blur());
}
const items = await p.evaluate(async (id) => {
  const m = await import('/js/packs/packs-api.js?v=2');
  const out = await m.act('packGet', { packId: id });
  return out.items.map((i) => ({ id: i.itemId, set: i.set, type: i.type, label: i.label, source: i.source, thumb: !!i.thumbUrl }));
}, S.amara).catch((e) => String(e));
info.items = items;
fs.writeFileSync(`${OUT}/info.json`, JSON.stringify(info, null, 1));
console.log(JSON.stringify(info, null, 1));
await b.close();
