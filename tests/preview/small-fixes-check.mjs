// Screen check for the Dec 8 small fixes (#8 docs header, #9 dashboard labels, #10 Skills phone layout,
// #11 feed rail). Phone and desktop, light and dark. node tests/preview/small-fixes-check.mjs [site] [shotsDir]
// The Skills list is stubbed (the test copy keeps Skills switched off), so only the layout is checked.
import fs from 'node:fs';
const { chromium } = await import('/home/sprite/alterwords-dev/node_modules/playwright/index.mjs');
const SITE = process.argv[2] || 'http://localhost:18080';
const SHOTS = process.argv[3] || '';
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const results = [];
const check = (name, pass, info = '') => results.push({ name, pass: !!pass, info });
const TAGS = ['youtube', 'automation', 'video', 'web', 'research', 'marketing', 'seo', 'testing', 'design', 'python', 'scraping', 'email'];
const SKILL = (i) => ({ name: `demo-skill-${i}`, title: `Demo skill ${i}`, summary: 'A stub skill for the layout check.', tags: ['video'], trust: 'reviewed', trustLabel: 'Reviewed', version: 1, author: { name: 'Media Lab' } });

const b = await chromium.launch();
for (const dev of ['phone', 'desktop']) {
  for (const scheme of ['light', 'dark']) {
    const m = dev === 'phone';
    const tagp = `${dev}/${scheme}`;
    const ctx = await b.newContext({ viewport: m ? { width: 390, height: 844 } : { width: 1366, height: 900 }, isMobile: m, hasTouch: m, colorScheme: scheme });
    await ctx.addInitScript((s) => { try { localStorage.setItem('theme', s); localStorage.setItem('aw-theme', s); } catch (_) {} }, scheme);
    await ctx.route('**/skills-api/**', (route) => {
      const u = route.request().url();
      const body = u.includes('/status') ? { ok: true, enabled: true, publishing: true }
        : u.includes('/tags') ? { tags: TAGS.map((t) => ({ tag: t })) }
        : u.includes('/list') ? { skills: [1, 2, 3].map(SKILL), next: null } : {};
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
    });
    const p = await ctx.newPage();
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    const noSideScroll = () => p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);

    // #8 docs header
    for (const [path, label] of [['/mcp-setup.html', 'mcp'], ['/guide.html', 'guide']]) {
      await p.goto(SITE + path, { waitUntil: 'load' });
      await p.waitForTimeout(800);
      const links = await p.$$eval('.docs-nav-link', (els) => els.map((e) => ({ h: e.getBoundingClientRect().height, text: e.innerText.trim(), cur: e.getAttribute('aria-current') })));
      check(`${tagp} ${label}: two header links`, links.length === 2, JSON.stringify(links));
      check(`${tagp} ${label}: links on one line`, links.every((l) => l.h < 44), links.map((l) => l.h).join(','));
      check(`${tagp} ${label}: ${m ? 'short' : 'full'} names`, m ? links[0].text === 'MCP' && links[1].text === 'Guide' : links[0].text === 'How our MCP works' && links[1].text === 'Agent guide', links.map((l) => l.text).join('|'));
      check(`${tagp} ${label}: current page marked`, links.filter((l) => l.cur === 'page').length === 1);
      check(`${tagp} ${label}: no sideways scroll`, await noSideScroll());
      if (SHOTS && m) await p.screenshot({ path: `${SHOTS}/${label}-${scheme}.png` });
    }

    // #9 dashboard labels
    await p.goto(SITE + '/dashboard.html', { waitUntil: 'load' });
    await p.waitForTimeout(1200);
    const pills = await p.$$eval('.owner-pill', (els) => els.map((e) => { const l = e.querySelector('.owner-pill-label'); const r = l && l.getBoundingClientRect(); return { vis: !!r && r.width > 0 && r.height > 0 && getComputedStyle(l).display !== 'none' }; }));
    check(`${tagp} dashboard: 6 section buttons`, pills.length === 6, String(pills.length));
    check(`${tagp} dashboard: every button shows its label`, pills.length && pills.every((x) => x.vis));
    const pillRow = await p.$eval('.owner-pills', (e) => ({ sw: e.scrollWidth, cw: e.clientWidth }));
    check(`${tagp} dashboard: button row fits`, pillRow.sw <= pillRow.cw + 1, JSON.stringify(pillRow));
    check(`${tagp} dashboard: no sideways scroll`, await noSideScroll());
    if (SHOTS && m) {
      await p.evaluate(() => { const d = document.querySelector('.aw-auth-overlay, #authModal, .auth-modal'); if (d) d.remove(); });
      await p.screenshot({ path: `${SHOTS}/dash-${scheme}.png`, clip: { x: 0, y: 0, width: 390, height: 160 } });
    }

    // #10 Skills
    await p.goto(SITE + '/skills.html', { waitUntil: 'load' });
    await p.waitForSelector('.sk-chip', { timeout: 8000 }).catch(() => {});
    await p.waitForTimeout(500);
    const sk = await p.evaluate(() => {
      const r = (s) => document.querySelector(s)?.getBoundingClientRect();
      const sel = [...document.querySelectorAll('.sk-search .sk-select')].map((e) => e.getBoundingClientRect());
      const chips = [...document.querySelectorAll('.sk-tags .sk-chip')].map((e) => Math.round(e.getBoundingClientRect().top));
      const tags = document.querySelector('.sk-tags');
      return { q: r('#skQ'), sel, chipRows: new Set(chips).size, chips: chips.length, tagScroll: tags ? tags.scrollWidth > tags.clientWidth : false };
    });
    check(`${tagp} skills: tags loaded`, sk.chips >= 10, String(sk.chips));
    check(`${tagp} skills: sort and filter on one row`, sk.sel.length === 2 && Math.abs(sk.sel[0].top - sk.sel[1].top) < 2);
    if (m) {
      check(`${tagp} skills: search on its own row`, sk.q && sk.sel[0] && sk.sel[0].top > sk.q.top + 10);
      check(`${tagp} skills: tags in one row`, sk.chipRows === 1, String(sk.chipRows));
      check(`${tagp} skills: tags scroll sideways`, sk.tagScroll);
    }
    check(`${tagp} skills: no sideways scroll`, await noSideScroll());
    if (SHOTS && m) await p.screenshot({ path: `${SHOTS}/skills-${scheme}.png` });

    // #11 feed rail
    await p.goto(SITE + '/', { waitUntil: 'load' });
    await p.waitForTimeout(2500);
    const rail = await p.evaluate(() => {
      const card = document.querySelector('.aw-feed-rail-card');
      const col = { getBoundingClientRect: () => ({ left: window.innerWidth / 2 - 300 }) };
      const r = card && card.getBoundingClientRect();
      const c = col && col.getBoundingClientRect();
      return { vis: !!r && r.width > 0 && getComputedStyle(document.querySelector('.aw-feed-rail')).display !== 'none', right: r && r.right, colLeft: c && c.left, links: document.querySelectorAll('.aw-feed-rail-link').length, icons: document.querySelectorAll('.aw-feed-rail-link .aw-ico, .aw-feed-rail-link svg').length };
    });
    if (m) check(`${tagp} feed: rail hidden on phone`, !rail.vis);
    else {
      check(`${tagp} feed: rail shows 4 links with icons`, rail.vis && rail.links === 4 && rail.icons >= 4, JSON.stringify(rail));
      check(`${tagp} feed: rail stays left of the feed`, rail.right <= rail.colLeft, JSON.stringify(rail));
      if (SHOTS) await p.screenshot({ path: `${SHOTS}/feed-${scheme}.png` });
    }
    check(`${tagp} feed: no sideways scroll`, await noSideScroll());
    check(`${tagp} no page errors`, errors.length === 0, errors.join(' | '));
    await ctx.close();
  }
}
await b.close();
const failed = results.filter((r) => !r.pass);
for (const r of failed) console.log('FAIL', r.name, r.info);
console.log(`${results.length - failed.length} of ${results.length} passed`);
process.exit(failed.length ? 1 : 0);
