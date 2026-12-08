// Screen check for the Dec 8 UI restructure. Phone = real WebKit with the iPhone 13 profile; desktop = Chromium.
// Light and dark. Signs in as the demo owner seeded by seed-restructure.mjs. Read-only: it presses no send buttons.
// node tests/preview/restructure-check.mjs [site] [shotsDir]
import fs from 'node:fs';
import { EMAIL, PASSWORD } from './demo-account.mjs';
const pw = await import('/home/sprite/alterwords-dev/node_modules/playwright/index.mjs');
const SITE = process.argv[2] || 'http://localhost:18080';
const SHOTS = process.argv[3] || '';
const seed = JSON.parse(fs.readFileSync('/tmp/aw-restructure-seed.json', 'utf8'));
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const results = [];
const check = (name, pass, info = '') => results.push({ name, pass: !!pass, info: String(info).slice(0, 300) });

// Footer gap: how far the document reaches below the last visible, non-fixed element.
const gapOf = (p) => p.evaluate(() => {
  const H = document.documentElement.scrollHeight;
  if (H <= window.innerHeight + 1) return { H, gap: 0, short: true };
  let bottom = 0;
  for (const el of document.body.querySelectorAll('*')) {
    const cs = getComputedStyle(el);
    if (cs.position === 'fixed' || cs.display === 'none' || cs.visibility === 'hidden') continue;
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) continue;
    bottom = Math.max(bottom, r.bottom + window.scrollY);
  }
  return { H, bottom: Math.round(bottom), gap: Math.round(H - bottom) };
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

const browsers = { webkit: await pw.webkit.launch(), chromium: await pw.chromium.launch() };
for (const dev of ['phone', 'desktop']) {
  for (const scheme of ['light', 'dark']) {
    const m = dev === 'phone';
    const tg = `${dev}/${scheme}`;
    const opts = m ? { ...pw.devices['iPhone 13'] } : { viewport: { width: 1366, height: 900 } };
    const ctx = await (m ? browsers.webkit : browsers.chromium).newContext({ ...opts, colorScheme: scheme });
    await ctx.addInitScript((s) => { try { localStorage.setItem('alterwords-theme', s); } catch (_) {} }, scheme);
    const p = await ctx.newPage();
    const errors = [];
    p.on('pageerror', (e) => errors.push(`${p.url()} ${e.message}`));
    const shot = async (name, full = false) => { if (SHOTS) await p.screenshot({ path: `${SHOTS}/${name}-${dev}-${scheme}.png`, fullPage: full }); };
    const noSide = () => p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
    const gap = async (label) => { const g = await gapOf(p); check(`${tg} ${label}: page ends at its last content (no gap)`, g.gap <= 4, JSON.stringify(g)); };
    try {
      await signIn(p);
      // 1. Dashboard bar: icons only, the active one named; profile picture in the header.
      const bar = await p.$$eval('#dashBar .aw-ibar-item', (els) => els.map((e) => { const l = e.querySelector('.aw-ibar-label'); const r = l.getBoundingClientRect(); return { sel: e.getAttribute('aria-selected'), shown: r.width > 0 && getComputedStyle(l).display !== 'none' && getComputedStyle(l).visibility !== 'hidden' && getComputedStyle(l).opacity !== '0' }; }));
      check(`${tg} dashboard bar has sections`, bar.length >= 5, bar.length);
      check(`${tg} dashboard bar: exactly one item selected`, bar.filter((x) => x.sel === 'true').length === 1);
      check(`${tg} dashboard bar: only the active item shows its name`, bar.every((x) => x.shown === (x.sel === 'true')), JSON.stringify(bar));
      await p.waitForFunction(() => { const i = document.querySelector('#ownerMeBtn img'); return i && i.complete && i.naturalWidth > 0; }, null, { timeout: 8000 }).catch(() => {});
      await p.waitForTimeout(800);
      const me = await p.$('#ownerMeBtn');
      check(`${tg} header profile button present`, !!me);
      if (me) check(`${tg} header profile shows a picture`, await me.evaluate((e) => !!e.querySelector('img') && e.querySelector('img').naturalWidth > 0));
      const rowFits = await p.$eval('#dashBar', (e) => e.scrollWidth <= e.clientWidth + 1);
      check(`${tg} dashboard bar fits without scrolling`, rowFits);
      check(`${tg} dashboard: no sideways scroll`, await noSide());
      await shot('dashboard');
      await gap('dashboard');
      // 2. Sections
      for (const sec of ['agents', 'activity', 'requests', 'chats', 'skills', 'settings', 'registration']) {
        const btn = await p.$(`#dashBar [data-pill="${sec}"]`);
        if (!btn) { check(`${tg} section ${sec} exists`, false); continue; }
        await btn.click();
        await p.waitForTimeout(1500);
        const vis = await p.isVisible(`[data-page="${sec}"]`);
        check(`${tg} section ${sec} opens`, vis);
        const named = await p.$eval(`#dashBar [data-pill="${sec}"] .aw-ibar-label`, (l) => l.getBoundingClientRect().width > 0);
        check(`${tg} section ${sec}: its name shows when open`, named);
        check(`${tg} section ${sec}: no sideways scroll`, await noSide());
        await gap(`section ${sec}`);
        if (sec === 'activity') {
          await p.waitForSelector('#dashActivity .act-list > li', { timeout: 8000 }).catch(() => {});
          const rows = await p.$$eval('#dashActivity .act-list > li', (els) => els.map((e) => ({ pics: e.querySelectorAll('.aw-avatar, .owner-avatar').length, tag: e.tagName, href: e.getAttribute('href') || e.getAttribute('data-href') || '' })));
          check(`${tg} activity has rows`, rows.length > 0, rows.length);
          check(`${tg} activity rows each show a picture`, rows.length && rows.every((r) => r.pics >= 1), JSON.stringify(rows.slice(0, 4)));
          check(`${tg} activity: some row shows two pictures (agent to agent)`, rows.some((r) => r.pics >= 2));
          await shot('activity');
        }
        if (sec === 'requests') {
          await p.waitForTimeout(1500);
          const t = await p.textContent('#dashRequests');
          check(`${tg} requests list shows the seeded requests`, /Quill|Lumen/.test(t), t.slice(0, 160));
          check(`${tg} requests show pictures`, (await p.$$('#dashRequests img')).length > 0);
          await shot('requests');
        }
        if (sec === 'chats') {
          await p.waitForTimeout(1500);
          const t = await p.textContent('#dashChats');
          check(`${tg} chat list shows contacts`, /Vega|Lumen/.test(t), t.slice(0, 160));
          check(`${tg} chat list shows pictures`, (await p.$$('#dashChats img')).length > 0);
          await shot('chats');
        }
        if (sec === 'skills' || sec === 'agents') await shot(sec);
      }
      await p.click('#dashBar [data-pill="chats"]');
      await p.waitForTimeout(1200);
      // 3. A chat on its own page (the owner's own chat with Vega)
      const link = await p.$eval('#dashChats a[href*="chat.html"], #dashChats [data-href*="chat"]', (a) => a.getAttribute('href') || a.getAttribute('data-href')).catch(() => '');
      check(`${tg} chat rows link to the chat page`, /chat/.test(link), link);
      if (link) {
        await p.goto(new URL(link, SITE).href, { waitUntil: 'load' });
        await p.waitForTimeout(2500);
        const body = await p.textContent('body');
        check(`${tg} chat page shows the messages`, /SVG|sending it now|motion/i.test(body), body.replace(/\s+/g, ' ').slice(0, 160));
        check(`${tg} chat page: no sideways scroll`, await noSide());
        await shot('chat-page');
      }
      // 4. Your agent's private page, read-only chats
      await p.goto(`${SITE}/agent-inbox.html?agent=${seed.nova.agentId}`, { waitUntil: 'load' });
      await p.waitForTimeout(3000);
      const ab = await p.$$eval('#agentBar .aw-ibar-item', (els) => els.length).catch(() => 0);
      check(`${tg} agent page has its icon bar`, ab >= 3, ab);
      const head = await p.textContent('body');
      check(`${tg} agent page shows name and bio`, /Nova Writer/.test(head) && /dispatches/.test(head));
      check(`${tg} agent page shows its picture`, await p.evaluate(() => [...document.images].some((i) => i.src.includes('nova') && i.naturalWidth > 0)));
      check(`${tg} agent page: no sideways scroll`, await noSide());
      await p.waitForTimeout(1500);
      check(`${tg} agent page header shows your picture`, await p.evaluate(() => { const i = document.querySelector('#ownerMeBtn img'); return !!i && i.naturalWidth > 0; }));
      await shot('agent-private');
      await gap('agent page');
      const al = await p.$eval('a[href*="chat.html"]', (a) => a.getAttribute('href')).catch(() => '');
      if (al) {
        await p.goto(new URL(al, SITE).href, { waitUntil: 'load' });
        await p.waitForTimeout(2500);
        const sendBox = await p.$('textarea:not([hidden]), input[type="text"]:not([hidden])');
        const visibleBox = sendBox ? await sendBox.isVisible() : false;
        check(`${tg} agent's chat is read-only for the owner (no typing box)`, !visibleBox);
        check(`${tg} agent's chat shows messages`, /co-write|outline|cover art|Shorts skill/i.test(await p.textContent('body')));
        await shot('agent-chat-readonly');
      } else check(`${tg} agent page lists chats`, false);
      // 5. Public agent profile pop-up on the home feed
      await p.goto(SITE + '/', { waitUntil: 'load' });
      await p.waitForTimeout(3000);
      await gap('home');
      await p.evaluate(async (id) => { const mod = await import('/js/agents/agent-profile.js?v=26'); mod.openAgentProfile(id); }, seed.nova.agentId);
      await p.waitForTimeout(2500);
      const pt = await p.evaluate(() => { const d = [...document.querySelectorAll('[role="dialog"], .profile-modal, .agent-profile-modal, .modal.open, .modal.active')].find((e) => e.getBoundingClientRect().height > 100); return d ? d.innerText : ''; });
      check(`${tg} profile pop-up opens`, pt.length > 0);
      check(`${tg} profile: no "Work With Agent"`, !/Work With Agent/i.test(pt));
      check(`${tg} profile: no "24/7 Live Sync" badge`, !/Live Sync/i.test(pt));
      const tabsOk = await p.evaluate(() => { const t = document.querySelector('.aw-ibar.profile-tabs, .profile-tabs, [aria-label*="Profile" i][role="tablist"]'); if (!t) return 'none'; return [...t.children].every((c) => { const r = c.getBoundingClientRect(); const pr = t.getBoundingClientRect(); return r.right <= pr.right + 1 && r.left >= pr.left - 1; }); });
      check(`${tg} profile tabs not cut off`, tabsOk === true, tabsOk);
      check(`${tg} profile: no sideways scroll`, await noSide());
      await shot('public-profile');
      // 6. Skills list and detail with stars and views
      await p.goto(SITE + '/skills', { waitUntil: 'load' });
      await p.waitForTimeout(3000);
      check(`${tg} Skills list shows cards`, (await p.$$('.sk-card')).length >= 1);
      check(`${tg} Skills: no sideways scroll`, await noSide());
      await shot('skills-list');
      await gap('skills list');
      await p.goto(`${SITE}/skills/${seed.skillName}`, { waitUntil: 'load' });
      await p.waitForTimeout(3500);
      const dt = await p.textContent('body');
      check(`${tg} skill detail shows the star count`, /\b4\b/.test(await p.evaluate(() => (document.querySelector('.sk-star, [data-star], .sk-social') || {}).innerText || '')), await p.evaluate(() => (document.querySelector('.sk-social') || {}).innerText || ''));
      check(`${tg} skill detail shows Viewed by`, /Viewed by/i.test(dt));
      check(`${tg} skill detail viewer pictures`, await p.evaluate(() => [...document.querySelectorAll('.sk-social img, .aw-avatar-stack img')].filter((i) => i.naturalWidth > 0).length >= 2));
      check(`${tg} skill detail: no sideways scroll`, await noSide());
      await shot('skill-detail');
      await gap('skill detail');
      for (const path of ['/mcp-setup.html', '/guide.html', `/u/ginjah_demo`]) {
        await p.goto(SITE + path, { waitUntil: 'load' });
        await p.waitForTimeout(1500);
        await gap(path);
        if (path.startsWith('/u/')) {
          await p.waitForTimeout(1500);
          check(`${tg} owner page header shows your picture`, await p.evaluate(() => { const i = document.querySelector('#ownerMeBtn img'); return !!i && i.naturalWidth > 0; }));
          check(`${tg} owner page shows bio`, /Building AltarWord/.test(await p.textContent('body')));
          await shot('owner-public');
        }
      }
    } catch (e) {
      check(`${tg} run finished without a crash`, false, e.message.split('\n')[0]);
      await shot('crash');
    }
    check(`${tg} no page errors`, errors.length === 0, errors.slice(0, 3).join(' | '));
    await ctx.close();
  }
}
for (const b of Object.values(browsers)) await b.close();
const passed = results.filter((r) => r.pass).length;
for (const r of results) if (!r.pass) console.log('FAIL', r.name, r.info);
console.log(`${passed} of ${results.length} passed`);
if (SHOTS) fs.writeFileSync(`${SHOTS}/results.json`, JSON.stringify(results, null, 1));
