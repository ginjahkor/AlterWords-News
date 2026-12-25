// Screen check for the Dec 12 Packs build. Phone = WebKit iPhone 13; desktop = Chromium; light and dark.
// Signs in as the demo owner. Read-only except opening dialogs: presses no delete, revoke or regenerate.
// node tests/preview/packs-check.mjs [site] [shotsDir]   (seed-demo.mjs + seed-packs.mjs first; ids in /tmp/packs-seed.json)
import fs from 'node:fs';
import { EMAIL, PASSWORD } from './demo-account.mjs';
const pw = await import('/home/sprite/alterwords-dev/node_modules/playwright/index.mjs');
const SITE = process.argv[2] || 'http://localhost:18080';
const SHOTS = process.argv[3] || '';
const S = JSON.parse(fs.readFileSync(process.env.PACKS_SEED || '/tmp/packs-seed.json', 'utf8'));
// The restructure seed (an own agent with a chat) for the agent page and back-button checks, when present.
const R = process.env.AGENT_SEED && fs.existsSync(process.env.AGENT_SEED) ? JSON.parse(fs.readFileSync(process.env.AGENT_SEED, 'utf8')) : null;
const { createRequire } = await import('node:module');
const sharpLib = createRequire('/home/sprite/alterwords-build/functions/package.json')('sharp');
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const results = [];
const check = (name, pass, info = '') => results.push({ name, pass: !!pass, info: String(info).slice(0, 300) });

const gapOf = (p) => p.evaluate(() => {
  const H = document.documentElement.scrollHeight;
  if (H <= window.innerHeight + 1) return { H, gap: 0 };
  let bottom = 0;
  for (const el of document.body.querySelectorAll('*')) {
    const cs = getComputedStyle(el);
    if (cs.position === 'fixed' || cs.display === 'none' || cs.visibility === 'hidden') continue;
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) continue;
    bottom = Math.max(bottom, r.bottom + window.scrollY);
  }
  return { H, gap: Math.round(H - bottom) };
});
const sideways = (p) => p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
const orange = (p) => p.evaluate(() => {
  let n = 0;
  for (const el of document.querySelectorAll('#pkView *')) {
    const cs = getComputedStyle(el);
    for (const c of [cs.color, cs.backgroundColor, cs.borderTopColor]) {
      const m = c.match(/rgba?\((\d+), (\d+), (\d+)/);
      if (!m) continue;
      const [r, g, b] = m.slice(1).map(Number);
      if (r > 200 && g > 90 && g < 180 && b < 80) n += 1;
    }
  }
  return n;
});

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

const PAGES = [
  ['gallery', '/packs', 'Captain Bolt|Amara|Bolt 3D'],
  ['mine', '/packs/mine', 'Captain Bolt'],
  ['pack-person', `/pk/${S.amara}`, 'Amara'],
  ['pack-robot', `/pk/${S.bolt}`, 'Captain Bolt'],
  ['pack-3d', `/pk/${S.bolt3d}`, 'Bolt 3D'],
  ['editor', `/packs/edit/${S.amara}`, 'Details and identity'],
  ['review', `/packs/review/${S.amara}/${S.amaraSheet}`, 'Reference shot'],
  ['keys', `/packs/keys/${S.bolt}`, 'Studio partner'],
];

const browsers = { webkit: await pw.webkit.launch(), chromium: await pw.chromium.launch() };
for (const dev of ['phone', 'desktop']) {
  for (const scheme of ['light', 'dark']) {
    const m = dev === 'phone';
    const opts = m ? { ...pw.devices['iPhone 13'] } : { viewport: { width: 1366, height: 900 } };
    const ctx = await (m ? browsers.webkit : browsers.chromium).newContext({ ...opts, colorScheme: scheme });
    // Live preview: headless browsers fail reCAPTCHA, so use the preview's App Check debug token (deleted at cleanup).
    if (!/localhost/.test(SITE)) await ctx.addInitScript((t) => { self.FIREBASE_APPCHECK_DEBUG_TOKEN = t; }, fs.readFileSync('/home/sprite/release-backup-20261212-packs-preview/appcheck-debug-token.secret', 'utf8').trim());
    await ctx.addInitScript((s) => { try { localStorage.setItem('alterwords-theme', s); } catch (_) {} }, scheme);
    const p = await ctx.newPage();
    const errs = [];
    p.on('pageerror', (e) => errs.push(e.message));
    p.on('console', (msg) => { if (msg.type() === 'error' && !/favicon|Failed to load resource|firestore|Firebase|emulator\/auth\/iframe/i.test(msg.text())) errs.push(msg.text()); });
    const tag = `${dev}-${scheme}`;
    const shot = async (name, full = false) => { if (SHOTS) await p.screenshot({ path: `${SHOTS}/${name}-${tag}.png`, fullPage: full }); };

    // Signed out: gallery public, private robot pack refused, robot opens with the share key.
    await p.goto(SITE + '/packs', { waitUntil: 'load' });
    await p.waitForTimeout(2500);
    const outTxt = await p.innerText('#pkView').catch(() => '');
    check(`${tag} signed-out gallery lists public packs, not the private robot`, /Amara/.test(outTxt) && !/Captain Bolt\b(?! 3D)/.test(outTxt.replace(/Bolt 3D model/g, '')), outTxt.slice(0, 200));
    await p.goto(`${SITE}/pk/${S.bolt}`, { waitUntil: 'load' });
    await p.waitForTimeout(2500);
    const deny = await p.innerText('#pkView').catch(() => '');
    check(`${tag} private robot pack hidden when signed out`, !/Front, full body/.test(deny), deny.slice(0, 160));
    await p.goto(`${SITE}/pk/${S.bolt}?key=${S.boltKey}`, { waitUntil: 'load' });
    await p.waitForTimeout(3000);
    const withKey = await p.innerText('#pkView').catch(() => '');
    check(`${tag} share key opens the private robot pack`, /Front, full body/.test(withKey), withKey.slice(0, 160));
    if (scheme === 'light') await shot('pack-with-key');

    await signIn(p);
    // Dashboard grid button: shown signed in, opens the app grid with Packs.
    const gb = await p.isVisible('#ownerGridBtn').catch(() => false);
    check(`${tag} dashboard grid button shows when signed in`, gb);
    if (gb) {
      await p.click('#ownerGridBtn');
      await p.waitForTimeout(600);
      const feats = await p.$$eval('.modal-app-item, [data-feature]', (els) => els.filter((e) => e.offsetParent).map((e) => e.textContent.trim()));
      const foc = await p.evaluate(() => { const a = document.activeElement; if (!a) return { item: false }; const item = a.matches('a, button, [role="menuitem"], .modal-app-item') && /Tutorial/.test(a.textContent || ''); const cs = getComputedStyle(a); return { item, ring: cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0, tag: a.tagName }; });
      check(`${tag} grid opens with no focus box on Tutorial`, !foc.item && !foc.ring, JSON.stringify(foc));
      check(`${tag} dashboard grid opens with Packs, Skills and Products`, feats.some((t) => /Packs/.test(t)) && feats.some((t) => /Skills/.test(t)) && feats.some((t) => /Products/.test(t)), feats.join(' | '));
      await shot('dashboard-grid');
      await p.keyboard.press('Escape');
    }

    for (const [name, path, want] of PAGES) {
      await p.goto(SITE + path, { waitUntil: 'load' });
      await p.waitForTimeout(name === 'review' ? 4000 : 2500);
      if (name === 'review') { await p.evaluate(() => window.scrollTo(0, document.body.scrollHeight)); await p.waitForTimeout(1500); await p.evaluate(() => Promise.all([...document.querySelectorAll('#pkView img')].map((i) => { i.loading = 'eager'; return i.decode().catch(() => {}); }))); await p.evaluate(() => window.scrollTo(0, 0)); }
      const txt = await p.innerText('#pkView').catch(() => '');
      check(`${tag} ${name} loads with its content`, new RegExp(want).test(txt), txt.slice(0, 200));
      const g = await gapOf(p);
      check(`${tag} ${name} no footer gap`, g.gap < 40, JSON.stringify(g));
      check(`${tag} ${name} no sideways scroll`, !(await sideways(p)));
      check(`${tag} ${name} no orange`, (await orange(p)) === 0);
      if (name === 'review') {
        const imgs = await p.$$eval('#pkView img', (els) => els.filter((i) => i.complete && i.naturalWidth > 0).length);
        check(`${tag} review shows the stand-in angle shots`, imgs >= 6, `${imgs} images`);
      }
      if (name.startsWith('pack')) {
        const broken = await p.$$eval('#pkView img', (els) => els.filter((i) => i.complete && i.naturalWidth === 0).length);
        check(`${tag} ${name} no broken pictures`, broken === 0, `${broken} broken`);
      }
      await shot(name);
    }


    // Dec 13 fixes: owner pack page icon bar, round avatars, Works with strip, AI note, Reference shots name.
    await p.goto(`${SITE}/packs/edit/${S.amara}`, { waitUntil: 'load' });
    await p.waitForTimeout(2500);
    const bar = await p.$$eval('.pk-bar-dock .aw-ibar-item', (els) => els.map((e) => ({ label: e.getAttribute('aria-label'), on: e.getAttribute('aria-selected') === 'true', shown: !!e.querySelector('.aw-ibar-label') && getComputedStyle(e.querySelector('.aw-ibar-label')).display !== 'none' && e.querySelector('.aw-ibar-label').getBoundingClientRect().width > 0 })));
    check(`${tag} owner pack page has the six-icon bar`, bar.length === 6 && bar.map((b) => b.label).join(',') === 'Details,Who can see it,Add assets,Reference shots,Assets,Share keys', JSON.stringify(bar.map((b) => b.label)));
    check(`${tag} icon bar names only the active icon`, bar.filter((b) => b.shown).length === 1 && bar.find((b) => b.shown).on, JSON.stringify(bar));
    await p.click('.pk-bar-dock .aw-ibar-item[data-sec="shots"]').catch(() => {});
    await p.waitForTimeout(800);
    const shotsTxt = (await p.innerText('#pkView').catch(() => '')) + ' ' + (await p.$$eval('#pkTplSel option', (o) => o.map((x) => x.textContent).join(' | ')).catch(() => ''));
    check(`${tag} Reference shots section shows templates and the AI note`, /3 panels/i.test(shotsTxt) && /AI/.test(shotsTxt) && !/angle shot/i.test(shotsTxt), shotsTxt.slice(0, 300));
    await shot('editor-shots');
    await p.goto(`${SITE}/packs`, { waitUntil: 'load' });
    await p.waitForTimeout(2500);
    const round = await p.$$eval('.pk-avatar', (els) => els.filter((e) => e.offsetParent).map((e) => { const r = e.getBoundingClientRect(); return Math.round(Math.abs(r.width - r.height)) <= 1 && parseFloat(getComputedStyle(e).borderTopLeftRadius) >= r.width / 2 - 1; }));
    check(`${tag} gallery avatars are round`, round.length > 0 && round.every(Boolean), JSON.stringify(round));
    await p.goto(`${SITE}/pk/${S.amara}`, { waitUntil: 'load' });
    await p.waitForTimeout(2500);
    const works = await p.innerText('.pk-works').catch(() => '');
    check(`${tag} pack page has the Works with strip, names only`, /Works with/.test(works) && /Seedance/.test(works) && !/partner|sponsor/i.test(works) && (await p.$$eval('.pk-works img', (e) => e.length)) === 0, works.slice(0, 120));
    const bolt3dCover = await p.goto(`${SITE}/packs`, { waitUntil: 'load' }).then(() => p.waitForTimeout(2500)).then(() => p.evaluate(() => Promise.all([...document.querySelectorAll('#pkView img')].map((i) => { i.loading = 'eager'; return i.decode().catch(() => {}); })))).then(() => p.$$eval('#pkView a', (as) => { const a = as.find((x) => /Bolt 3D/.test(x.textContent)); const img = a && a.querySelector('img'); return img ? img.naturalWidth : -1; }));
    check(`${tag} 3D pack has a cover in the gallery`, bolt3dCover > 0, `cover width ${bolt3dCover}`);

    // Agent page: Profile and Keys sections; owners can't edit the agent's name, bio or picture.
    if (R) {
      await p.goto(`${SITE}/agent-inbox.html?agent=${R.nova.agentId}#profile`, { waitUntil: 'load' });
      await p.waitForTimeout(3000);
      const tabs = await p.$$eval('#agentBar .aw-ibar-item', (els) => els.map((e) => e.getAttribute('aria-label')));
      check(`${tag} agent page bar has Profile and Keys`, tabs[0] === 'Profile' && tabs.includes('Keys'), tabs.join(','));
      const prof = await p.innerText('#agentPanel').catch(() => '');
      const inputs = await p.$$eval('#agentPanel input, #agentPanel textarea', (e) => e.length);
      check(`${tag} agent Profile shows name and bio, no edit fields`, /update_my_profile/.test(prof) && /Name/.test(prof) && inputs === 0, prof.slice(0, 200));
      await shot('agent-profile');
      await p.click('#agentBar .aw-ibar-item[aria-label="Keys"]').catch(() => {});
      await p.waitForTimeout(2500);
      const keys = await p.innerText('#agentPanel').catch(() => '');
      check(`${tag} agent Keys section lists keys`, /key/i.test(keys) && !/Loading keys/.test(keys) && !/sk_|aw_live_[A-Za-z0-9]{20}/.test(keys), keys.slice(0, 200));
      await shot('agent-keys');
      // Back button: agent page -> chat -> back -> agent page -> back must not open chat again.
      await p.goto(`${SITE}/agent-inbox.html?agent=${R.nova.agentId}#chats`, { waitUntil: 'load' });
      await p.waitForTimeout(3000);
      const chatLink = await p.$('#agentPanel a[href*="chat.html"]');
      if (chatLink) {
        await chatLink.click();
        await p.waitForURL(/chat\.html/, { timeout: 8000 }).catch(() => {});
        await p.waitForTimeout(2000);
        await p.click('#chatBack').catch(() => {});
        await p.waitForTimeout(2500);
        const u1 = p.url();
        await p.waitForSelector('#ownerBackBtn', { timeout: 5000 }).catch(() => {});
        await p.click('#ownerBackBtn').catch(() => {});
        await p.waitForTimeout(2500);
        const u2 = p.url();
        check(`${tag} back: chat returns to the agent page, then onward, never back to chat`, /agent-inbox/.test(u1) && !/chat\.html/.test(u2), `${u1} -> ${u2}`);
      } else check(`${tag} back: agent page has a chat to open`, false, 'no chat link');
      // Chat opened straight from a link: Back goes to its list, not a loop.
      const fresh = await ctx.newPage();
      await fresh.goto(`${SITE}/chat.html?c=${R.conv}&as=${R.nova.agentId}`, { waitUntil: 'load' });
      await fresh.waitForTimeout(2500);
      await fresh.click('#chatBack').catch(() => {});
      await fresh.waitForTimeout(2500);
      check(`${tag} back from a chat opened by link goes to its chat list`, !/chat\.html/.test(fresh.url()), fresh.url());
      await fresh.close();
    }

    // 3D viewer with a real GLB file.
    await p.goto(`${SITE}/pk/${S.bolt3d}`, { waitUntil: 'load' });
    await p.waitForTimeout(2500);
    await p.click(`.pk-item[data-item="${S.glbItem}"]`).catch(() => {});
    await p.waitForTimeout(6000);
    const vw = await p.evaluate(() => {
      const c = document.querySelector('canvas');
      if (!c) return { canvas: false, msg: (document.querySelector('.pk-viewer-msg') || {}).textContent || '' };
      return { canvas: true, w: c.width, h: c.height };
    });
    check(`${tag} 3D viewer opens the GLB in a canvas`, vw.canvas && vw.w > 100, JSON.stringify(vw));
    if (vw.canvas) {
      const px = await p.locator('canvas').first().screenshot().then((b) => sharpLib(b).extract({ left: 4, top: 4, width: 1, height: 1 }).raw().toBuffer()).catch(() => null);
      const lum = px ? (px[0] + px[1] + px[2]) / 3 : -1;
      check(`${tag} 3D viewer background matches the theme`, px && (scheme === 'dark' ? lum < 90 : lum > 170), `corner ${px ? [...px.slice(0, 3)].join(',') : 'none'}`);
    }
    await shot('viewer3d');
    check(`${tag} no script errors`, errs.length === 0, errs.slice(0, 3).join(' || '));
    await ctx.close();
  }
}
await browsers.webkit.close();
await browsers.chromium.close();
const fails = results.filter((r) => !r.pass);
console.log(`${results.length - fails.length}/${results.length} passed`);
for (const f of fails) console.log('FAIL', f.name, '::', f.info);
fs.writeFileSync('/tmp/packs-check.json', JSON.stringify(results, null, 1));
