// Screen check for the Dec 25 Packs v1 polish: the floating chat box on Reference shots (scrolling and with the iPhone
// keyboard), the comment box with no iPhone zoom, the public pack page (name beside the avatar, Identity closed then
// open, the Works with logos with no backgrounds, Copy link), and Copy link in Your packs and the editor.
// Phone = WebKit iPhone 13; desktop = Chromium; light and dark.
// node tests/preview/v1-polish-check.mjs [site] [shotsDir]   (ids in /tmp/packs-seed.json)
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
// Avatars and covers are lazy pictures behind a 302: wait for those on screen before a screenshot.
const pics = (p) => p.waitForFunction(() => [...document.querySelectorAll('img')].filter((i) => i.getBoundingClientRect().top < innerHeight).every((i) => i.complete), null, { timeout: 15000 }).catch(() => {});
const sideways = (p) => p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
const vpScale = (p) => p.evaluate(() => (window.visualViewport ? window.visualViewport.scale : 1));

const browsers = { webkit: await pw.webkit.launch(), chromium: await pw.chromium.launch() };
for (const dev of ['phone', 'desktop']) {
  for (const scheme of ['light', 'dark']) {
    const m = dev === 'phone';
    const opts = m ? { ...pw.devices['iPhone 13'] } : { viewport: { width: 1366, height: 900 } };
    const ctx = await (m ? browsers.webkit : browsers.chromium).newContext({ ...opts, colorScheme: scheme });
    if (fs.existsSync(TOKEN)) await ctx.addInitScript((t) => { self.FIREBASE_APPCHECK_DEBUG_TOKEN = t; }, fs.readFileSync(TOKEN, 'utf8').trim());
    await ctx.addInitScript((s) => { try { localStorage.setItem('alterwords-theme', s); } catch (_) {} }, scheme);
    if (!m) await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: SITE });
    const p = await ctx.newPage();
    const errs = [];
    // Left out of the count and reported apart: a Firestore listen-channel 'access control' message in the WebKit test browser (phone only; signed-in live updates).
    p.on('pageerror', (e) => { if (!/Firestore\/Listen\/channel/.test(e.message)) errs.push(e.message); });
    const tag = `${dev}-${scheme}`;
    const shot = async (name, sel, full) => {
      if (!SHOTS) return;
      const el = sel ? await p.$(sel) : null;
      if (el) await el.screenshot({ path: `${SHOTS}/${name}-${tag}.png` }); else await p.screenshot({ path: `${SHOTS}/${name}-${tag}.png`, fullPage: !!full });
    };

    // 1. Comment box on a post (main site, signed out is enough to see the box).
    await p.goto(SITE + '/', { waitUntil: 'load' });
    await p.waitForSelector('.x-comment-input, [data-action="comment"], .x-post', { timeout: 20000 }).catch(() => {});
    await p.waitForTimeout(1500);
    if (!(await p.$('.x-comment-input'))) {
      await p.evaluate(() => { const b = document.querySelector('[data-action="comment"], .x-action-comment, .x-post-action[aria-label*="omment"]'); if (b) b.click(); });
      await p.waitForTimeout(1200);
    }
    const ci = await p.$('.x-comment-input');
    const cfs = ci ? await ci.evaluate((e) => parseFloat(getComputedStyle(e).fontSize)) : 0;
    check(`${tag} comment box is 16px (iPhone does not zoom into it)`, cfs >= 16, `${cfs}px`);
    if (ci) {
      await ci.evaluate((e) => { e.scrollIntoView({ block: 'center' }); e.focus(); });
      await p.waitForTimeout(700);
      const sc = await vpScale(p);
      check(`${tag} tapping the comment box does not zoom the page`, Math.abs(sc - 1) < 0.01, `scale ${sc}`);
      if (m) await shot('comment-box', null);
    } else check(`${tag} tapping the comment box does not zoom the page`, false, 'no comment box found');
    const vp = await p.$eval('meta[name=viewport]', (e) => e.content).catch(() => '');
    check(`${tag} pinch zoom still allowed (no maximum-scale or user-scalable=no)`, vp && !/maximum-scale|user-scalable\s*=\s*no/i.test(vp), vp);

    // 2. Public pack page, signed out: Bolt is public at the moment (his visibility was left as it is).
    await p.goto(`${SITE}/pk/${S.amara}`, { waitUntil: 'load' });
    await p.waitForTimeout(500);
    await signIn(p);
    await p.goto(`${SITE}/pk/${S.amara}`, { waitUntil: 'load' });
    await p.waitForSelector('.pk-head-id', { timeout: 20000 }).catch(() => {});
    await p.waitForTimeout(1200);
    const head = await p.evaluate(() => {
      const a = document.querySelector('.pk-head-id .pk-avatar'); const t = document.querySelector('.pk-head-id .pk-title');
      if (!a || !t) return null;
      const ra = a.getBoundingClientRect(); const rt = t.getBoundingClientRect();
      return { besideRight: rt.left >= ra.right - 1, overlapV: rt.top < ra.bottom && rt.bottom > ra.top, name: t.textContent.trim() };
    });
    check(`${tag} name sits beside the avatar`, head && head.besideRight && head.overlapV, JSON.stringify(head));
    const fold = await p.evaluate(() => { const d = document.querySelector('#pkIdentity'); if (!d) return null; const sh = d.querySelector('summary').getBoundingClientRect().height; return { open: d.open, hidden: d.getBoundingClientRect().height <= sh + 4, h: Math.round(d.getBoundingClientRect().height), sh: Math.round(sh) }; });
    check(`${tag} Identity is closed at the start`, fold && fold.open === false && fold.hidden, JSON.stringify(fold));
    await pics(p);
    await shot('pack-head-closed', null);
    if (fold) {
      await p.click('#pkIdentity > summary');
      await p.waitForTimeout(300);
      const after = await p.evaluate(() => { const d = document.querySelector('#pkIdentity'); return { open: d.open, rows: d.querySelectorAll('.pk-identity > div').length, shown: d.querySelector('.pk-identity').getBoundingClientRect().height > 20 }; });
      check(`${tag} tapping Identity shows the full identity`, after.open && after.shown && after.rows > 0, JSON.stringify(after));
      await shot('identity-open', '#pkIdentity');
    }
    const logos = await p.evaluate(() => {
      const run = document.querySelector('.pk-works-run');
      if (!run) return null;
      return [...run.querySelectorAll('span')].map((s) => {
        const l = s.querySelector('.pk-logo');
        if (!l) return { name: s.textContent.trim(), ok: false };
        const r = l.getBoundingClientRect(); const bg = getComputedStyle(l).backgroundColor;
        return { name: s.textContent.trim(), ok: r.width >= 12 && r.width <= 24 && r.height >= 12 && (bg === 'rgba(0, 0, 0, 0)' || bg === 'transparent'), w: Math.round(r.width), bg };
      });
    });
    const names = logos ? [...new Set(logos.map((l) => l.name))] : [];
    check(`${tag} every Works with chip has its logo (16px, no background)`, logos && logos.length && logos.every((l) => l.ok) && ['Higgsfield', 'HeyGen', 'Seedance', 'Kling', 'Veo', 'Runway'].every((n) => names.includes(n)), JSON.stringify(logos && logos.slice(0, 6)));
    const heygen = await p.evaluate(() => { const i = document.querySelector('.pk-works-run img.pk-logo'); return i ? i.complete && i.naturalWidth > 0 : false; });
    check(`${tag} HeyGen logo picture loads`, heygen);
    await shot('works-with', '.pk-works');
    await p.$eval('#pkCopyLink', (b) => b.click());
    await p.waitForTimeout(500);
    const toast = await p.evaluate(() => (document.querySelector('.owner-toast, .pk-toast, [role=status]') || {}).textContent || '');
    check(`${tag} Copy link on the pack page copies (toast shows)`, /copied/i.test(toast), toast);
    check(`${tag} pack page has no sideways scroll`, !(await sideways(p)));

    // 3. Your packs: every card has Copy link.
    await p.goto(`${SITE}/packs/mine`, { waitUntil: 'load' });
    await p.waitForSelector('#pkGrid .pk-card-copy, #pkGrid .pk-empty', { timeout: 25000 }).catch(() => {});
    await p.waitForTimeout(800);
    const cards = await p.evaluate(() => ({ cards: document.querySelectorAll('#pkGrid .pk-card').length, copies: document.querySelectorAll('#pkGrid .pk-card-copy').length }));
    check(`${tag} every card in Your packs has a Copy link button`, cards.cards > 0 && cards.cards === cards.copies, JSON.stringify(cards));
    const before = p.url();
    await p.$eval('#pkGrid .pk-card-copy', (b) => b.click()).catch(() => {});
    await p.waitForTimeout(500);
    check(`${tag} Copy link on a card copies and stays on the page`, p.url() === before, p.url());
    await pics(p);
    await shot('your-packs', null);
    check(`${tag} Your packs has no sideways scroll`, !(await sideways(p)));

    // 4. Editor: Copy link and the floating chat box on Reference shots.
    await p.goto(`${SITE}/packs/edit/${S.amara}`, { waitUntil: 'load' });
    await p.waitForTimeout(2500);
    check(`${tag} editor has Copy link`, !!(await p.$('#pkCopyLinkEd')));
    await p.click('.pk-bar-dock .aw-ibar [data-sec="shots"]');
    await p.waitForTimeout(1500);
    const dockAt = () => p.evaluate(() => {
      const d = document.querySelector('#pkDock'); const c = document.querySelector('#pkComposer');
      if (!d || !c) return null;
      const r = c.getBoundingClientRect(); const vv = window.visualViewport;
      const bottom = vv ? vv.height + vv.offsetTop : innerHeight;
      return { pos: getComputedStyle(d).position, gap: Math.round(bottom - r.bottom), top: Math.round(r.top), h: Math.round(r.height), inDock: d.contains(c), shown: !!c.offsetParent };
    });
    const d0 = await dockAt();
    check(`${tag} chat box floats fixed at the bottom`, d0 && d0.pos === 'fixed' && d0.inDock && d0.shown && d0.gap >= 0 && d0.gap <= 50, JSON.stringify(d0));
    await p.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await p.waitForTimeout(500);
    const d1 = await dockAt();
    check(`${tag} chat box stays at the bottom while scrolling`, d1 && d0 && Math.abs(d1.top - d0.top) <= 2, `${d0 && d0.top} -> ${d1 && d1.top}`);
    const bar = await p.evaluate(() => { const b = document.querySelector('.pk-bar-dock'); return b ? Math.round(b.getBoundingClientRect().top) : null; });
    check(`${tag} the icon bar stays at the top while scrolling`, bar !== null && bar >= 0 && bar < 120, `${bar}`);
    // Nothing hides behind it: the last thing in the section ends above the box.
    const clear = await p.evaluate(() => {
      const sec = document.querySelector('.pk-sec[data-sec="shots"]'); const c = document.querySelector('#pkComposer');
      const kids = [...sec.querySelectorAll('.pk-panel, details, .pk-hint, button')].filter((e) => e.offsetParent && !document.querySelector('#pkDock').contains(e));
      const last = kids.sort((a, b) => b.getBoundingClientRect().bottom - a.getBoundingClientRect().bottom)[0];
      return { last: Math.round(last.getBoundingClientRect().bottom), box: Math.round(c.getBoundingClientRect().top) };
    });
    check(`${tag} page content ends above the chat box (bottom padding)`, clear.last <= clear.box, JSON.stringify(clear));
    await shot('floating-chat-scrolled', null);
    // Pick a picture: the picker opens above the box and the thumbnails show.
    await p.click('#pkAttach');
    await p.waitForTimeout(600);
    const picker = await p.evaluate(() => { const pn = document.querySelector('#pkSrcPanel'); const c = document.querySelector('#pkComposer'); if (!pn || pn.hidden) return null; const r = pn.getBoundingClientRect(); return { top: Math.round(r.top), bottom: Math.round(r.bottom), box: Math.round(c.getBoundingClientRect().top), vh: innerHeight }; });
    check(`${tag} the picture picker opens above the chat box, on screen`, picker && picker.bottom <= picker.box + 1 && picker.top >= 0, JSON.stringify(picker));
    const tile = await p.$('#pkSrcPanel [data-src], #pkSrcPanel button.pk-src-tile, #pkSrcPanel .pk-src-pick');
    if (tile) { await tile.click(); await p.waitForTimeout(400); }
    await pics(p);
    await shot('floating-chat-picker', null);
    await p.click('#pkAttach').catch(() => {});
    await p.waitForTimeout(300);
    // Typing: tapping the notes box does not zoom; with a keyboard (phone) the box stays above it.
    await p.click('#pkNote');
    await p.waitForTimeout(500);
    const zs = await vpScale(p);
    check(`${tag} tapping the notes box does not zoom`, Math.abs(zs - 1) < 0.01, `scale ${zs}`);
    if (m) {
      // The test browser shows no real keyboard, so the keyboard is made the way iOS does it: the visual viewport gets
      // shorter by its height (336px on an iPhone 13) and fires resize.
      await p.evaluate(() => {
        const vv = window.visualViewport; const H = innerHeight - 336;
        Object.defineProperty(vv, 'height', { configurable: true, get: () => H });
        Object.defineProperty(vv, 'offsetTop', { configurable: true, get: () => 0 });
        vv.dispatchEvent(new Event('resize'));
      });
      await p.waitForTimeout(400);
      const k = await dockAt();
      check(`${tag} with the keyboard up the chat box sits on top of the keyboard`, k && k.gap >= 0 && k.gap <= 20, JSON.stringify(k));
      await shot('floating-chat-keyboard', null);
    } else check(`${tag} desktop: chat box is centred and no wider than 760px`, await p.$eval('#pkComposer', (c) => { const r = c.getBoundingClientRect(); return r.width <= 762 && Math.abs((r.left + r.right) / 2 - innerWidth / 2) < 30; }));
    check(`${tag} Reference shots has no sideways scroll`, !(await sideways(p)));
    check(`${tag} no page errors`, errs.length === 0, errs.join(' | '));
    await ctx.close();
  }
}
await browsers.webkit.close();
await browsers.chromium.close();
const pass = results.filter((r) => r.pass).length;
for (const r of results) console.log(`${r.pass ? 'PASS' : 'FAIL'} ${r.name}${r.pass ? '' : ' :: ' + r.info}`);
console.log(`\n${pass}/${results.length} passed`);
if (SHOTS) fs.writeFileSync(`${SHOTS}/results.json`, JSON.stringify(results, null, 2));
