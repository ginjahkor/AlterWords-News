// Screen check for the Dec 13 (run 6) Reference shots flow. Phone = WebKit iPhone 13; desktop = Chromium; light and dark.
// Signs in as the demo owner and opens the Amara pack's Reference shots section. Presses nothing that makes or saves shots,
// except picking pictures and templates. The "no pictures" state is checked on the 3D-only pack (it has no uploaded images).
// node tests/preview/refshots-flow-check.mjs [site] [shotsDir]   (ids in /tmp/packs-seed.json)
import fs from 'node:fs';
import { EMAIL, PASSWORD } from './demo-account.mjs';
const pw = await import('/home/sprite/alterwords-dev/node_modules/playwright/index.mjs');
const SITE = process.argv[2] || 'https://ginjah-x--packs-preview-epy9qmnr.web.app';
const SHOTS = process.argv[3] || '';
const S = JSON.parse(fs.readFileSync('/tmp/packs-seed.json', 'utf8'));
const TOKEN = process.env.APPCHECK_TOKEN_FILE || '/home/sprite/release-backup-20261212-packs-preview/appcheck-debug-token.secret';
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const results = [];
const check = (name, pass, info = '') => results.push({ name, pass: !!pass, info: String(info).slice(0, 300) });

async function signIn(p) {
  await p.goto(SITE + '/dashboard.html', { waitUntil: 'load' });
  await p.waitForTimeout(1500);
  if (await p.isVisible('#dashBar').catch(() => false)) return;
  await p.evaluate(() => { const b = document.querySelector('#dashSignInBtn, [data-action="sign-in"], #ownerSignInOpen'); if (b) b.click(); });
  if (!(await p.isVisible('#ownerEmailInput').catch(() => false))) {
    await p.goto(SITE + '/', { waitUntil: 'load' });
    await p.click('#gridBtn');
    await p.click('#modalProfileBtn');
  }
  await p.waitForSelector('#ownerEmailInput', { state: 'visible', timeout: 15000 });
  await p.fill('#ownerEmailInput', EMAIL);
  await p.fill('#ownerPasswordInput', PASSWORD);
  await p.click('#ownerSubmitBtn');
  await p.waitForURL('**/dashboard.html**', { timeout: 20000, waitUntil: 'domcontentloaded' }).catch(() => {});
  if (!p.url().includes('dashboard')) await p.goto(SITE + '/dashboard.html', { waitUntil: 'load' });
  await p.waitForSelector('#dashBar', { timeout: 25000 });
}
const openShots = async (p, packId) => {
  await p.goto(`${SITE}/packs/edit/${packId}`, { waitUntil: 'load' });
  await p.waitForTimeout(2500);
  await p.click('.pk-bar-dock .aw-ibar [data-sec="shots"]');
  await p.waitForTimeout(2000);
};
const sideways = (p) => p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);

const browsers = { webkit: await pw.webkit.launch(), chromium: await pw.chromium.launch() };
for (const dev of ['phone', 'desktop']) {
  for (const scheme of ['light', 'dark']) {
    const m = dev === 'phone';
    const opts = m ? { ...pw.devices['iPhone 13'] } : { viewport: { width: 1366, height: 900 } };
    const ctx = await (m ? browsers.webkit : browsers.chromium).newContext({ ...opts, colorScheme: scheme });
    if (fs.existsSync(TOKEN)) await ctx.addInitScript((t) => { self.FIREBASE_APPCHECK_DEBUG_TOKEN = t; }, fs.readFileSync(TOKEN, 'utf8').trim());
    await ctx.addInitScript((s) => { try { localStorage.setItem('alterwords-theme', s); } catch (_) {} }, scheme);
    const p = await ctx.newPage();
    const errs = [];
    p.on('pageerror', (e) => errs.push(e.message));
    const tag = `${dev}-${scheme}`;
    const shot = async (name, sel) => {
      if (!SHOTS) return;
      const el = sel ? await p.$(sel) : null;
      if (el) await el.screenshot({ path: `${SHOTS}/${name}-${tag}.png` }); else await p.screenshot({ path: `${SHOTS}/${name}-${tag}.png` });
    };
    await signIn(p);
    await openShots(p, S.amara);
    const bar = await p.$eval('.pk-bar-dock .aw-ibar [data-sec="shots"]', (b) => ({ label: b.textContent.trim(), svg: !!b.querySelector('svg') })).catch(() => ({}));
    check(`${tag} icon bar has the Reference shots item with an icon`, bar.svg && /Reference shots/.test(bar.label), JSON.stringify(bar));
    const lead = await p.innerText('.pk-rs-lead').catch(() => '');
    check(`${tag} plain explanation at the top`, /from your own picture/.test(lead) && /Kling, Seedance and Veo/.test(lead) && /until you keep it/.test(lead), lead);
    const steps = await p.$$eval('.pk-steps li', (els) => els.map((e) => e.textContent.trim()));
    check(`${tag} four steps shown`, steps.length === 4, steps.join(' | '));
    const srcs = await p.$$eval('#pkSrcGrid .pk-src[data-src]', (els) => els.map((e) => ({ on: e.classList.contains('on'), img: !!(e.querySelector('img') && e.querySelector('img').naturalWidth) })));
    check(`${tag} step 1 shows the pack's pictures as thumbnails`, srcs.length >= 1 && srcs.every((s) => s.img), JSON.stringify(srcs));
    check(`${tag} one picture picked to start`, srcs.filter((s) => s.on).length === 1, JSON.stringify(srcs));
    if (srcs.length >= 2) {
      await p.click('#pkSrcGrid .pk-src[data-src]:not(.on)');
      await p.waitForTimeout(300);
      const on = await p.$$eval('#pkSrcGrid .pk-src.on', (els) => els.length);
      check(`${tag} tapping another picture adds it`, on === 2, `${on} picked`);
    }
    const tpls = await p.$$eval('#pkTpls .pk-tpl', (els) => els.map((e) => ({ dia: !!e.querySelector('.pk-tpl-dia svg rect'), models: /works with/.test(e.textContent), on: e.classList.contains('on') })));
    check(`${tag} step 2 shows all 11 templates with a panel diagram and models`, tpls.length === 11 && tpls.every((t) => t.dia && t.models), `${tpls.length} cards`);
    check(`${tag} default template picked`, tpls.filter((t) => t.on).length === 1);
    await p.click('#pkTpls .pk-tpl:not(.on) >> nth=0');
    await p.waitForTimeout(300);
    const sum = await p.innerText('#pkGenSummary').catch(() => '');
    check(`${tag} step 3 summary counts pictures, sets and shots`, /From \d pictures?: 2 sets, \d+ shots/.test(sum), sum);
    const btn = await p.$eval('#pkStartSheet', (b) => ({ dis: b.disabled, txt: b.textContent.trim() }));
    check(`${tag} Make reference shots button is ready`, !btn.dis && /Make reference shots/.test(btn.txt), JSON.stringify(btn));
    const prov = await p.$eval('#pkProvider', (s) => s.value).catch(() => '');
    check(`${tag} Google Gemini is the default image service`, prov === 'gemini', prov);
    const list = await p.innerText('#pkSheets').catch(() => '');
    check(`${tag} step 4 lists sets to review`, /Review and keep|Open/.test(list), list.slice(0, 120));
    check(`${tag} no sideways scroll`, !(await sideways(p)));
    await p.evaluate(() => window.scrollTo(0, 0));
    await shot('flow-top');
    await shot('flow-full', '#pkGenPanel');
    // No pictures yet: every demo pack has a picture, so the browser drops images from the pack's data for this one check
    // (page-side only; nothing is changed on the server).
    await p.route('**/ownerApi**', async (route) => {
      let body = {};
      try { body = JSON.parse(route.request().postData() || '{}'); } catch (_) {}
      if (body.action !== 'packGet') return route.continue();
      const res = await route.fetch();
      const j = await res.json();
      if (Array.isArray(j.items)) j.items = j.items.filter((i) => i.type !== 'image');
      return route.fulfill({ response: res, json: j });
    });
    await openShots(p, S.amara);
    const empty = await p.innerText('#pkSrcGrid').catch(() => '');
    check(`${tag} no-pictures state says what to do and links to Add files`, /No pictures in this pack yet/.test(empty) && /Go to Add files/.test(empty), empty.slice(0, 160));
    const dis = await p.$eval('#pkStartSheet', (b) => b.disabled).catch(() => null);
    check(`${tag} Make button is off with no picture`, dis === true);
    await shot('flow-empty', '#pkStep1');
    await p.click('#pkSrcGrid [data-go="add"]');
    await p.waitForTimeout(800);
    const addVisible = await p.isVisible('.pk-sec[data-sec="add"]').catch(() => false);
    check(`${tag} Go to Add files opens Add files`, addVisible);
    check(`${tag} no script errors`, errs.length === 0, errs.slice(0, 3).join(' || '));
    await ctx.close();
  }
}
await browsers.webkit.close();
await browsers.chromium.close();
const fails = results.filter((r) => !r.pass);
console.log(`${results.length - fails.length}/${results.length} passed`);
for (const f of fails) console.log('FAIL', f.name, '::', f.info);
fs.writeFileSync('/tmp/refshots-flow-check.json', JSON.stringify(results, null, 1));
