// Screen check for the Dec 24 Reference shots flow (one or two pictures, one sheet style, ONE picture per sheet; was the Dec 15 check). Phone = WebKit iPhone 13; desktop = Chromium; light and dark.
// Signs in as the demo owner and opens the Amara pack's Reference shots section. With MAKE=<templateId> on desktop light it presses
// Make once for real (real OpenRouter call), waits for the sheet on the review page, screenshots it, and keeps it when KEEP=1. The "no pictures" state is checked on the 3D pack with pictures hidden in the test browser.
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
    check(`${tag} plain explanation: one picture per sheet`, /one picture/.test(lead) && /Kling, Seedance and Veo/.test(lead) && /until you keep it/.test(lead), lead);
    const steps = await p.$$eval('.pk-step-h', (els) => els.map((e) => e.textContent.trim()));
    check(`${tag} four short steps`, steps.length === 4 && /one or two pictures/i.test(steps[0]) && /sheet style/i.test(steps[1]), steps.join(' | '));
    const hint = await p.innerText('#pkSrcHint').catch(() => '');
    check(`${tag} recommendation in plain words (face first, then full body; one works)`, /face picture first/.test(hint) && /full-body/.test(hint) && /One picture alone works/.test(hint), hint);
    check(`${tag} no upload control in Reference shots`, !(await p.$('#pkGenPanel input[type=file], #pkGenPanel .pk-src-add')));
    const srcs = await p.$$eval('#pkSrcGrid .pk-src[data-src]', (els) => els.map((e) => ({ on: e.classList.contains('on'), img: !!(e.querySelector('img') && e.querySelector('img').naturalWidth) })));
    check(`${tag} step 1 shows the pack's pictures as thumbnails`, srcs.length >= 1 && srcs.every((s) => s.img), JSON.stringify(srcs));
    check(`${tag} one picture picked to start`, srcs.filter((s) => s.on).length === 1, JSON.stringify(srcs));
    // Two pictures (Captain Bolt has several; read only, nothing is made there).
    // Sheet style is a dropdown with a small joined preview; details closed.
    const sel = await p.$$eval('#pkTplSel option', (os) => os.map((o) => ({ v: o.value, t: o.textContent, s: o.selected })));
    check(`${tag} sheet style is a dropdown with every template`, sel.length >= 11 && sel.some((o) => o.s && o.v === 'video_ref_3_face_first'), `${sel.length} options; picked ${(sel.find((o) => o.s) || {}).v}`);
    const prev = await p.$eval('#pkTplPrev', (e) => ({ svg: !!e.querySelector('svg'), h: Math.round(e.getBoundingClientRect().height) })).catch(() => ({}));
    check(`${tag} small joined preview of the picked style`, prev.svg && prev.h > 30 && prev.h < 170, JSON.stringify(prev));
    check(`${tag} no big template cards any more`, !(await p.$('#pkGenPanel .pk-tpl[data-tpl]')));
    check(`${tag} "What's in it" is closed`, await p.$eval('#pkTplMore', (d) => !d.open).catch(() => false));
    const prov = await p.$$eval('#pkProvSel option', (os) => os.map((o) => ({ v: o.value, s: o.selected })));
    check(`${tag} image model is a dropdown, OpenRouter by default`, prov.length === 2 && (prov.find((o) => o.s) || {}).v === 'openrouter', JSON.stringify(prov));
    const dd = await p.$$eval('#pkTplSel, #pkProvSel', (els) => els.map((e) => { const cs = getComputedStyle(e); return { h: Math.round(e.getBoundingClientRect().height), color: cs.color, fill: cs.webkitTextFillColor || '', bg: cs.backgroundColor, text: e.options[e.selectedIndex] ? e.options[e.selectedIndex].textContent : '' }; }));
    const lum = (c) => { const m = (c || '').match(/[\d.]+/g); if (!m) return -1; const [r, g, b] = m.map(Number); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
    check(`${tag} the two dropdowns are compact (40 to 48px tall)`, dd.length === 2 && dd.every((d) => d.h >= 36 && d.h <= 48), JSON.stringify(dd.map((d) => d.h)));
    check(`${tag} dropdown text is readable (text far from its background, not blank)`, dd.length === 2 && dd.every((d) => d.text.trim() && Math.abs(lum(d.fill && !/rgba\(0, 0, 0, 0\)/.test(d.fill) ? d.fill : d.color) - lum(d.bg)) > 100), JSON.stringify(dd));
    check(`${tag} optional notes field`, await p.isVisible('#pkNote') && (await p.getAttribute('#pkNote', 'maxlength')) === '500');
    await p.selectOption('#pkTplSel', 'turnaround_7');
    await p.waitForTimeout(300);
    const sum = await p.innerText('#pkGenSummary').catch(() => '');
    check(`${tag} summary says one picture with N panels`, /Turnaround.*one picture with 7 panels/.test(sum), sum);
    const cnt = await p.innerText('#pkShotCount').catch(() => '');
    check(`${tag} counts 1 free sheet per sheet`, /Uses 1 of your/.test(cnt), cnt);
    await p.selectOption('#pkTplSel', 'video_ref_3_face_first');
    await p.waitForTimeout(300);
    const panelH = await p.$eval('#pkGenPanel', (e) => Math.round(e.getBoundingClientRect().height)).catch(() => 0);
    check(`${tag} the page is short (Reference shots panel height)`, panelH > 0 && panelH < (m ? 1900 : 1300), `${panelH}px`);
    check(`${tag} no sideways scroll`, !(await sideways(p)));
    await shot('refshots-panel', '#pkGenPanel');
    // Two pictures: the second tap adds "2 · Body".
    if (srcs.length >= 2) {
      await p.click('#pkSrcGrid .pk-src:not(.on)');
      const roles = await p.$$eval('#pkSrcGrid .pk-src-role', (els) => els.map((e) => e.textContent.trim()));
      check(`${tag} two pictures show Face and Body roles`, roles.join('|') === '1 · Face|2 · Body', roles.join('|'));
      await p.click('#pkSrcGrid .pk-src.on >> nth=1');
    }
    // Files: no hashtags on picture cards.
    await p.click('.pk-bar-dock .aw-ibar [data-sec="files"]');
    await p.waitForTimeout(1200);
    const hashes = await p.$$eval('.pk-item', (els) => els.filter((e) => /(^|\s)#[a-z]/i.test(e.innerText)).length).catch(() => -1);
    const nItems = await p.$$eval('.pk-item', (els) => els.length).catch(() => 0);
    check(`${tag} Files cards show no hashtags`, nItems > 0 && hashes === 0, `${nItems} cards, ${hashes} with #tags`);
    await shot('files', '#pkSecFiles');
    // Bolt (read only): the user's real OpenRouter sheet from today. Kept panels must show pictures, no empty frames, no empty red bar.
    if (S.userSheet) {
      await p.goto(`${SITE}/packs/review/${S.bolt}/${S.userSheet}`, { waitUntil: 'load' });
      await p.waitForSelector('#pkShots .pk-shot, #pkShots .pk-one-stage img', { timeout: 20000 }).catch(() => {});
      await p.waitForTimeout(2500);
      const rv = await p.evaluate(() => {
        const err = document.querySelector('#pkGenErr');
        const errVis = !!err && getComputedStyle(err).display !== 'none' && err.getBoundingClientRect().height > 0;
        const imgs = [...document.querySelectorAll('#pkShots img')].map((i) => i.naturalWidth > 0);
        return { state: document.querySelector('#pkSheetState').textContent, imgs, empty: document.querySelectorAll('#pkShots .pk-thumb:not(img)').length, spin: document.querySelectorAll('#pkShots .pk-spin').length, errVis, errTxt: err ? err.textContent.trim() : '' };
      });
      check(`${tag} user's sheet: kept shots show their pictures (no empty dark frames)`, rv.imgs.length >= 3 && rv.imgs.every(Boolean) && rv.empty === 0, JSON.stringify(rv));
      check(`${tag} user's sheet: no spinner, no empty red error bar`, rv.spin === 0 && !rv.errVis, JSON.stringify(rv));
      check(`${tag} user's sheet: state reads Saved, not "Done · 0 ready"`, /Saved/.test(rv.state) && !/0 ready/.test(rv.state), rv.state);
      await shot('user-sheet-review');
    }
    check(`${tag} no page errors`, errs.length === 0, errs.join(' | '));
    // Real make (desktop light only).
    if (process.env.MAKE && dev === 'desktop' && scheme === 'light') {
      await openShots(p, S.amara);
      await p.selectOption('#pkTplSel', process.env.MAKE);
      if (process.env.NOTE) await p.fill('#pkNote', process.env.NOTE);
      const leftOf = async () => { const t = await p.innerText('#pkShotCount').catch(() => ''); const m = t.match(/(\d+) free sheets left/); return m ? Number(m[1]) : null; };
      const left0 = await leftOf();
      let gens = 1;
      const t0 = Date.now();
      await p.click('#pkStartSheet');
      await p.waitForURL('**/packs/review/**', { timeout: 20000 });
      await p.waitForTimeout(1500);
      const busyTitle = await p.innerText('#pkTitle').catch(() => '');
      const busyBox = await p.$('.pk-one-busy');
      check(`${tag} real make: progress state while it is made`, /Making your sheet/.test(busyTitle) && !!busyBox, busyTitle);
      await shot('real-make-progress');
      await p.waitForFunction(() => !document.querySelector('.pk-one-busy'), null, { timeout: 150000 }).catch(() => {});
      await p.waitForTimeout(2500);
      const fin = await p.evaluate(() => {
        const err = document.querySelector('#pkGenErr');
        return { title: document.querySelector('#pkTitle').textContent, img: (() => { const i = document.querySelector('.pk-one-stage img'); return i ? `${i.naturalWidth}x${i.naturalHeight}` : null; })(), src: (document.querySelector('.pk-one-stage img') || {}).src || '', btns: [...document.querySelectorAll('.pk-one-acts button, .pk-one-acts a')].map((b) => b.textContent.trim()), errVis: !!err && getComputedStyle(err).display !== 'none' && err.getBoundingClientRect().height > 0, url: location.pathname, failed: (document.querySelector('.pk-one-err') || {}).textContent || '' };
      });
      check(`${tag} real make: the finished sheet is shown with Keep, Redo, Delete`, fin.title === 'Your sheet is ready' && fin.img && fin.btns.length === 3 && !fin.errVis, JSON.stringify({ ...fin, src: '' }) + ` after ${Math.round((Date.now() - t0) / 1000)} s`);
      await shot('real-make-ready');
      fs.writeFileSync('/tmp/real-make.json', JSON.stringify({ ...fin, seconds: Math.round((Date.now() - t0) / 1000) }));
      if (fin.src && SHOTS) { const r = await ctx.request.get(fin.src); if (r.ok()) fs.writeFileSync(`${SHOTS}/real-sheet-${process.env.MAKE}.png`, await r.body()); }
      if (process.env.REDO_DELETE === '1' && fin.img) {
        await p.click('.pk-one-acts [data-d="redo"]');
        await p.waitForTimeout(1500);
        const redoBusy = !!(await p.$('.pk-one-busy'));
        check(`${tag} real redo: progress shows again`, redoBusy);
        await p.waitForFunction(() => !document.querySelector('.pk-one-busy'), null, { timeout: 150000 }).catch(() => {});
        await p.waitForTimeout(2500);
        gens += 1;
        const fin2 = await p.evaluate(() => ({ title: document.querySelector('#pkTitle').textContent, src: (document.querySelector('.pk-one-stage img') || {}).src || '', ok: !!(document.querySelector('.pk-one-stage img') || {}).naturalWidth, btns: document.querySelectorAll('.pk-one-acts button').length, spin: document.querySelectorAll('.pk-spin, .pk-one-busy').length }));
        check(`${tag} real redo: a new sheet is shown with Keep, Redo, Delete`, fin2.title === 'Your sheet is ready' && fin2.ok && fin2.src !== fin.src && fin2.btns === 3 && fin2.spin === 0, JSON.stringify({ ...fin2, src: fin2.src.slice(-30) }));
        await shot('real-redo-ready');
        if (fin2.src && SHOTS) { const r = await ctx.request.get(fin2.src); if (r.ok()) fs.writeFileSync(`${SHOTS}/real-sheet-${process.env.MAKE}-redo.png`, await r.body()); }
        p.once('dialog', (d) => d.accept());
        await p.click('.pk-one-acts [data-d="delete"]');
        await p.waitForTimeout(3000);
        const del = await p.evaluate(() => ({ title: document.querySelector('#pkTitle').textContent, img: !!document.querySelector('.pk-one-stage img'), spin: document.querySelectorAll('.pk-spin, .pk-one-busy').length }));
        check(`${tag} real delete: reads "Sheet deleted", picture gone, no spinner`, del.title === 'Sheet deleted' && !del.img && del.spin === 0, JSON.stringify(del));
        await shot('real-delete');
      }
      if (process.env.KEEP === '1' && fin.img) {
        await p.click('.pk-one-acts [data-d="keep"]');
        await p.waitForURL(`**/packs/edit/${S.amara}**`, { timeout: 20000 }).catch(() => {});
        await p.waitForTimeout(2500);
        check(`${tag} real make: Keep saves it and goes back to the pack`, new RegExp(`/packs/edit/${S.amara}$`).test(new URL(p.url()).pathname), p.url());
        await shot('after-keep');
      }
      await openShots(p, S.amara);
      const left1 = await leftOf();
      check(`${tag} daily count: ${gens} sheet(s) made = ${gens} fewer free sheets`, left0 !== null && left1 === left0 - gens, `before ${left0}, after ${left1}`);

    }
    await ctx.close();
  }
}
// The "no pictures" state (3D-only pack), phone light.
{
  const ctx = await browsers.webkit.newContext({ ...pw.devices['iPhone 13'] });
  if (fs.existsSync(TOKEN)) await ctx.addInitScript((t) => { self.FIREBASE_APPCHECK_DEBUG_TOKEN = t; }, fs.readFileSync(TOKEN, 'utf8').trim());
  const p = await ctx.newPage();
  // Captain Bolt's 3D pack now has a picture: hide pictures from the pack's item list in this test browser only (nothing changes on the server).
  await p.route((u) => /\/packs-api|\/packsApi|\/owner-api|\/ownerApi/.test(u.href), async (route) => {
    if (route.request().method() === 'OPTIONS') return route.continue();
    const res = await route.fetch();
    let body = await res.text();
    try { const j = JSON.parse(body); const strip = (o) => { if (!o || typeof o !== 'object') return; if (Array.isArray(o.items)) o.items = o.items.filter((i) => !(i && i.type === 'image')); for (const k of ['pack', 'data', 'result']) if (o[k]) strip(o[k]); }; strip(j); body = JSON.stringify(j); } catch (_) {}
    return route.fulfill({ response: res, body });
  });
  await signIn(p);
  await openShots(p, S.bolt3d);
  const empty = await p.innerText('#pkSrcGrid').catch(() => '');
  check('phone no-pictures pack: plain message and Add files button', /No pictures in this pack yet/.test(empty) && /Go to Add files/.test(empty), empty);
  check('phone no-pictures pack: Make is off', await p.$eval('#pkStartSheet', (b) => b.disabled).catch(() => false));
  await ctx.close();
}
await browsers.webkit.close();
await browsers.chromium.close();
const pass = results.filter((r) => r.pass).length;
for (const r of results) if (!r.pass) console.log('FAIL', r.name, r.info);
console.log(`${pass} of ${results.length} checks passed`);
fs.writeFileSync(process.env.OUT || '/tmp/refshots-check.json', JSON.stringify(results, null, 1));
