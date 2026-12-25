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
    check(`${tag} three short steps (style, pictures and notes, review)`, steps.length === 3 && /sheet style/i.test(steps[0]) && /pictures and notes/i.test(steps[1]) && /keep/i.test(steps[2]), steps.join(' | '));
    const hint = await p.innerText('#pkSrcHint').catch(() => '');
    check(`${tag} recommendation in plain words (up to 6, face first, then full body)`, /up to 6 pictures/.test(hint) && /face picture first/.test(hint) && /full-body/.test(hint), hint);
    check(`${tag} no upload control in Reference shots`, !(await p.$('#pkGenPanel input[type=file], #pkGenPanel .pk-src-add, #pkDock input[type=file], #pkDock .pk-src-add')));
    // Chat-style composer: a rounded pill with + (attach), the notes box and a send button.
    const pill = await p.evaluate(() => {
      const c = document.querySelector('#pkComposer'); const t = document.querySelector('#pkNote');
      if (!c || !t) return null;
      const r = c.getBoundingClientRect();
      return { radius: parseFloat(getComputedStyle(c).borderTopLeftRadius), w: Math.round(r.width), vw: innerWidth, ph: t.placeholder, fs: parseFloat(getComputedStyle(t).fontSize), max: t.maxLength, attach: !!c.querySelector('#pkAttach svg'), send: !!c.querySelector('#pkSend svg') };
    });
    check(`${tag} notes box is a chat-style pill with + and send`, pill && pill.radius >= 20 && pill.attach && pill.send && pill.ph === 'Describe a style or add notes (optional)' && pill.max === 500 && pill.w <= pill.vw, JSON.stringify(pill));
    check(`${tag} every field is at least 16px (no iPhone focus zoom)`, await p.$$eval('#pkGenPanel input, #pkGenPanel select, #pkGenPanel textarea, #pkDock input, #pkDock textarea', (els) => els.filter((e) => e.offsetParent).every((e) => parseFloat(getComputedStyle(e).fontSize) >= 16)), '');
    const natural = await p.evaluate(() => [...document.querySelectorAll('#pkGenPanel select')].map((s) => { const c = s.cloneNode(true); c.style.cssText = 'width:auto;min-width:0;position:absolute;visibility:hidden'; document.body.append(c); const w = c.getBoundingClientRect().width; c.remove(); return Math.round(w); }));
    check(`${tag} every dropdown fits the screen even at its natural width (longest option)`, natural.every((w) => w <= 360), natural.join(', '));
    // Nothing picked to start: no silent auto-pick.
    check(`${tag} no picture is picked to start`, (await p.$$eval('#pkSrcChips .pk-chipimg', (e) => e.length)) === 0 && (await p.$eval('#pkStartSheet', (b) => b.disabled)), '');
    check(`${tag} picker is closed until + is tapped`, await p.$eval('#pkSrcPanel', (e) => e.hidden));
    await p.click('#pkAttach');
    await p.waitForFunction(() => [...document.querySelectorAll('#pkSrcGrid img')].every((i) => i.complete), null, { timeout: 15000 }).catch(() => {});
    await p.waitForTimeout(300);
    const srcs = await p.$$eval('#pkSrcGrid .pk-src[data-src]', (els) => els.map((e) => ({ on: e.classList.contains('on'), img: !!(e.querySelector('img') && e.querySelector('img').naturalWidth), sheet: e.classList.contains('pk-src-sheet') })));
    const groups = await p.$$eval('#pkSrcGrid .pk-src-group', (els) => els.map((e) => e.textContent.trim()));
    check(`${tag} + opens every picture in the pack (uploads and kept sheets) as thumbnails`, srcs.length >= 3 && srcs.every((s) => s.img) && srcs.some((s) => s.sheet) && groups.some((g) => /Your pictures/.test(g)) && groups.some((g) => /Reference sheets/.test(g)), `${srcs.length} pictures; groups ${groups.join(' | ')}`);
    await shot('picker-open', '#pkStep2');
    // Pick 1, 2 and 3 pictures: roles 1 · Face, 2 · Body, 3; chips show them and can be removed.
    const pickN = async (n) => { for (let k = 0; k < n; k += 1) await p.click('#pkSrcGrid .pk-src:not(.on) >> nth=0'); await p.waitForTimeout(200); };
    const chipRoles = () => p.$$eval('#pkSrcChips .pk-chipimg-role', (els) => els.map((e) => e.textContent.trim()));
    await pickN(1);
    check(`${tag} pick 1: one chip, Make is on`, (await chipRoles()).join('|') === 'Picked' && !(await p.$eval('#pkStartSheet', (b) => b.disabled)), (await chipRoles()).join('|'));
    await pickN(1);
    check(`${tag} pick 2: Face and Body roles`, (await chipRoles()).join('|') === '1 · Face|2 · Body', (await chipRoles()).join('|'));
    await pickN(1);
    const r3 = await chipRoles();
    const sum3 = await p.innerText('#pkGenSummary').catch(() => '');
    check(`${tag} pick 3: Face, Body, 3; summary names 3 pictures`, r3.join('|') === '1 · Face|2 · Body|3' && /3 pictures/.test(sum3), `${r3.join('|')} / ${sum3}`);
    await p.click('#pkSrcDone');
    await p.waitForTimeout(300);
    await shot('composer-3-pictures', '#pkStep2');
    await p.click('#pkSrcChips .pk-chipimg-x >> nth=2');
    await p.waitForTimeout(200);
    check(`${tag} a chip's x removes that picture`, (await chipRoles()).length === 2, (await chipRoles()).join('|'));
    check(`${tag} no sideways scroll with pictures picked`, !(await sideways(p)));
    if (m) {
      await p.tap('#pkNote');
      await p.waitForTimeout(900);
      const z = await p.evaluate(() => ({ scale: visualViewport.scale, sw: document.documentElement.scrollWidth, vw: innerWidth }));
      check(`${tag} focusing the notes pill does not zoom the page`, z.scale === 1 && z.sw <= z.vw + 1, JSON.stringify(z));
      await p.keyboard.type('soft watercolour style');
      await shot('composer-focused');
      await p.evaluate(() => document.activeElement.blur());
      await p.fill('#pkNote', '');
    }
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
    // Assets (was Files): no hashtags; the section is called Assets; kept sheets have their own Reference sheets filter.
    const recent = await p.innerText('#pkRecent').catch(() => '');
    check(`${tag} Reference shots shows only a small link to kept sheets, no history list`, /kept sheets? in Assets › Reference sheets/.test(recent) && !(await p.$('#pkSheets, #pkHistoryWrap')), recent);
    await p.click('.pk-bar-dock .aw-ibar [data-sec="files"]');
    await p.waitForTimeout(1200);
    const hashes = await p.$$eval('.pk-item', (els) => els.filter((e) => /(^|\s)#[a-z]/i.test(e.innerText)).length).catch(() => -1);
    const nItems = await p.$$eval('.pk-item', (els) => els.length).catch(() => 0);
    check(`${tag} Assets cards show no hashtags`, nItems > 0 && hashes === 0, `${nItems} cards, ${hashes} with #tags`);
    const names = await p.evaluate(() => ({ bar: [...document.querySelectorAll('.pk-bar-dock .aw-ibar [data-sec]')].map((b) => b.getAttribute('aria-label') || b.textContent.trim()), h: [...document.querySelectorAll('.pk-sec:not([hidden]) h2')].map((h) => h.textContent.trim()), body: document.querySelector('.pk-editor, main').innerText }));
    check(`${tag} called Assets, never Files`, names.bar.some((x) => /^Assets$/.test(x)) && names.bar.some((x) => /Add assets/.test(x)) && names.h.some((x) => /^Assets$/.test(x)) && !/\bFiles\b|Add files/.test(names.body), JSON.stringify({ bar: names.bar, h: names.h }));
    await p.click('#pkSets [data-set="angles"]').catch(() => {});
    await p.waitForTimeout(500);
    const sheets = await p.$$eval('#pkItems .pk-item', (els) => els.map((e) => ({ sheet: e.classList.contains('pk-item-sheet'), img: !!(e.querySelector('img') && e.querySelector('img').naturalWidth), fit: e.querySelector('img') ? getComputedStyle(e.querySelector('img')).objectFit : '' })));
    check(`${tag} Assets › Reference sheets shows the kept sheets as whole-picture cards`, sheets.length >= 1 && sheets.every((x) => x.sheet && x.img && x.fit === 'contain'), JSON.stringify(sheets.slice(0, 3)));
    await shot('assets-sheets', '.pk-sec[data-sec="files"]');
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
      // PICK=id1,id2,... picks those pictures in that order (face first).
      await p.click('#pkAttach');
      for (const id of (process.env.PICK || '').split(',').filter(Boolean)) await p.click(`#pkSrcGrid [data-src="${id}"]`);
      await p.click('#pkSrcDone');
      const picked = await p.$$eval('#pkSrcChips .pk-chipimg', (e) => e.length);
      check(`${tag} real make: ${picked} pictures picked`, picked === (process.env.PICK || '').split(',').filter(Boolean).length, String(picked));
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
        const land = await p.evaluate((src) => ({ sec: !document.querySelector('.pk-sec[data-sec="files"]').hidden, filt: (document.querySelector('#pkSets .on, #pkSets [aria-pressed="true"]') || {}).textContent || '', n: document.querySelectorAll('#pkItems .pk-item-sheet').length }));
        check(`${tag} real make: Keep lands on Assets › Reference sheets and the new sheet is there`, land.sec && /Reference sheets/.test(land.filt) && land.n >= 1, JSON.stringify(land));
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
  check('phone no-pictures pack: plain message and Add assets button', /No pictures in this pack yet/.test(empty) && /Go to Add assets/.test(empty), empty);
  check('phone no-pictures pack: Make is off', await p.$eval('#pkStartSheet', (b) => b.disabled).catch(() => false));
  await ctx.close();
}
await browsers.webkit.close();
await browsers.chromium.close();
const pass = results.filter((r) => r.pass).length;
for (const r of results) if (!r.pass) console.log('FAIL', r.name, r.info);
console.log(`${pass} of ${results.length} checks passed`);
fs.writeFileSync(process.env.OUT || '/tmp/refshots-check.json', JSON.stringify(results, null, 1));
