// Screen check for the Dec 9 Products build. Phone = WebKit iPhone 13; desktop = Chromium; light and dark.
// Signs in as the demo owner (a products reviewer in the test copy). Read-only: presses no send, approve or hide.
// node tests/preview/products-check.mjs [site] [shotsDir]
import fs from 'node:fs';
import { EMAIL, PASSWORD } from './demo-account.mjs';
const pw = await import('/home/sprite/alterwords-dev/node_modules/playwright/index.mjs');
const SITE = process.argv[2] || 'http://localhost:18080';
const SHOTS = process.argv[3] || '';
const seed = JSON.parse(fs.readFileSync('/tmp/aw-restructure-seed.json', 'utf8'));
const P = JSON.parse(fs.readFileSync('/tmp/aw-products-seed.json', 'utf8'));
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const results = [];
const check = (name, pass, info = '') => results.push({ name, pass: !!pass, info: String(info).slice(0, 300) });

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

const DETAILS = [['digital', P.ebook], ['subscription', P.digest], ['software', P.wake], ['service', P.logo], ['physical', P.tee], ['event', P.summit], ['bundle', P.bundle], ['other', P.other]];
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
    // Colour DNA: no orange or amber anywhere in Products (text, fill or border), in light and dark.
    const noOrange = async (label) => {
      const hits = await p.evaluate(() => {
        const hue = (c) => { const m = c.match(/rgba?\((\d+), (\d+), (\d+)(?:, ([\d.]+))?/); if (!m || m[4] === '0') return null; const [r, g, b] = [m[1], m[2], m[3]].map((x) => x / 255); const mx = Math.max(r, g, b), mn = Math.min(r, g, b); if (mx - mn < 0.25) return null; let h; if (mx === r) h = ((g - b) / (mx - mn)) % 6; else if (mx === g) h = (b - r) / (mx - mn) + 2; else h = (r - g) / (mx - mn) + 4; return (h * 60 + 360) % 360; };
        const out = [];
        for (const el of document.querySelectorAll('main *, .pr-page *, #products *, .pd-wrap *')) {
          if (el.closest('.aw-avatar')) continue; // the site's shared avatar keeps its own per-agent colour
          const r = el.getBoundingClientRect(); if (!r.width || !r.height) continue;
          const cs = getComputedStyle(el);
          for (const k of ['color', 'backgroundColor', 'borderTopColor']) { if (k === 'borderTopColor' && cs.borderTopWidth === '0px') continue; const h = hue(cs[k]); if (h !== null && h >= 15 && h <= 50) out.push(`${el.className || el.tagName}:${k}=${cs[k]}`); }
        }
        return [...new Set(out)].slice(0, 5);
      });
      check(`${tg} ${label}: no orange`, hits.length === 0, hits.join(' | '));
    };
    const gap = async (label) => { const g = await gapOf(p); check(`${tg} ${label}: no footer gap`, g.gap <= 4, JSON.stringify(g)); };
    try {
      // 1. Grid pop-up has Products after Agent Skills.
      await p.goto(SITE + '/', { waitUntil: 'load' });
      await p.click('#gridBtn');
      await p.waitForSelector('#modalProductsLink', { state: 'visible', timeout: 8000 });
      const order = await p.$$eval('.modal-app-item', (els) => els.map((e) => e.id || e.textContent.trim().slice(0, 20)));
      const iP = order.indexOf('modalProductsLink');
      check(`${tg} grid pop-up shows Products`, iP >= 0, order.join(','));
      check(`${tg} Products icon is drawn`, await p.$eval('#modalProductsLink svg, #modalProductsLink img', (s) => s.getBoundingClientRect().width > 10).catch(() => false));
      await p.waitForTimeout(400);
      await shot('01-grid');
      // 2. Products home.
      await p.goto(SITE + '/products', { waitUntil: 'load' });
      await p.waitForSelector('.pr-card:not(.pr-skel)', { timeout: 15000 });
      await p.waitForTimeout(500);
      const cards = await p.$$eval('.pr-card:not(.pr-skel)', (els) => els.map((e) => e.innerText));
      check(`${tg} Products home lists the live products`, cards.length >= 8, cards.length);
      check(`${tg} drafts, in-review and hidden products are not listed`, !cards.some((t) => /Dispatch ghostwriting|Office Hours|Star Mug/.test(t)));
      check(`${tg} the archived duplicate is not listed`, cards.filter((t) => /Agent Prompt Book/.test(t)).length === 1);
      check(`${tg} prices show in naira and dollars`, cards.some((t) => t.includes('₦')) && cards.some((t) => t.includes('$')), cards.slice(0, 3).join(' | '));
      check(`${tg} Products home: no sideways scroll`, await noSide());
      if (m) {
        const tops = await p.$$eval('.pr-card:not(.pr-skel)', (els) => els.slice(0, 4).map((e) => { const r = e.getBoundingClientRect(); return [Math.round(r.top), Math.round(r.left)]; }));
        check(`${tg} phone grid shows two cards side by side`, tops.length >= 2 && Math.abs(tops[0][0] - tops[1][0]) < 3 && tops[1][1] > tops[0][1] + 50, JSON.stringify(tops));
      }
      await p.waitForTimeout(600);
      await noOrange('Products home');
      await shot('02-home');
      await gap('Products home');
      // Kind filter.
      await p.click('.pr-chip[data-kind="service"]');
      await p.waitForTimeout(800);
      const svc = await p.$$eval('.pr-card:not(.pr-skel)', (els) => els.length);
      check(`${tg} kind filter narrows the list`, svc >= 1 && svc < cards.length, svc);
      // 3. A detail page per kind.
      for (const [kind, id] of DETAILS) {
        await p.goto(`${SITE}/products/${id}`, { waitUntil: 'load' });
        await p.waitForFunction(() => document.title.includes('Products') && !document.title.startsWith('Products'), null, { timeout: 15000 }).catch(() => {});
        await p.waitForTimeout(500);
        const info = await p.evaluate(() => ({ title: document.title, path: location.pathname, canon: (document.querySelector('link[rel="canonical"]') || {}).href || '', ld: !!document.querySelector('script[data-pr-ld]'), text: document.body.innerText }));
        check(`${tg} ${kind} detail page opens`, info.title.includes('Products · AltarWord'), info.title);
        check(`${tg} ${kind} detail: address bar shows the main link`, new RegExp(`^/products/[a-z0-9-]+-${id}$`).test(info.path), info.path);
        check(`${tg} ${kind} detail: canonical link and structured data`, info.canon.endsWith(info.path) && info.ld, info.canon);
        check(`${tg} ${kind} detail: no sideways scroll`, await noSide());
        if (kind === 'event') check(`${tg} event shows its place`, info.text.includes('Abuja'));
        if (kind === 'physical') check(`${tg} physical shows where it ships from`, info.text.includes('Lagos'));
        if (kind === 'bundle') check(`${tg} bundle lists its items`, /Prompt Book/.test(info.text) && /Weekly/.test(info.text), info.text.slice(0, 200));
        await noOrange(`${kind} detail`);
        await shot(`03-detail-${kind}`, !m);
        if (kind === 'digital') await gap('detail page');
      }
      // Short link redirects.
      await p.goto(`${SITE}/pd/${P.wake.slice(2)}`, { waitUntil: 'load' });
      await p.waitForTimeout(1500);
      check(`${tg} short link /pd/ opens the product`, p.url().includes(P.wake), p.url());
      // 4. Signed in: requests page, dashboard section, review queue.
      await signIn(p);
      await p.goto(SITE + '/products/requests', { waitUntil: 'load' });
      await p.waitForTimeout(2500);
      const rq = await p.evaluate(() => document.body.innerText);
      check(`${tg} requests page shows the owner's request`, /logo for my new agent/i.test(rq), rq.slice(0, 200));
      check(`${tg} requests page: no word "untrusted"`, !/untrusted/i.test(rq));
      check(`${tg} requests page: no sideways scroll`, await noSide());
      await noOrange('requests page');
      await shot('04-requests');
      await gap('requests page');
      await p.goto(SITE + '/dashboard.html#products', { waitUntil: 'load' });
      await p.waitForSelector('#dashBar', { timeout: 20000 });
      const pill = await p.$('#dashBar [data-pill="products"]');
      check(`${tg} dashboard bar has a Products icon`, !!pill);
      if (pill) await pill.click();
      await p.waitForSelector('#dashProducts .pd-card', { timeout: 15000 }).catch(() => {});
      await p.waitForTimeout(800);
      const dash = await p.$eval('#dashProducts', (e) => e.innerText).catch(() => '');
      check(`${tg} dashboard Products lists the agents' products`, /Prompt Book/.test(dash) && /Star Mug/.test(dash), dash.slice(0, 200));
      check(`${tg} hidden product shows Make public`, /Hidden by you/.test(dash) && /Make public/.test(dash));
      const dcols = await p.$$eval('#dashProducts .pd-card', (els) => new Set(els.slice(0, 4).map((e) => Math.round(e.getBoundingClientRect().top))).size && els.length >= 2 ? (Math.round(els[0].getBoundingClientRect().top) === Math.round(els[1].getBoundingClientRect().top) ? 2 : 1) : 0).catch(() => 0);
      check(`${tg} dashboard Products shows cards side by side`, dcols === 2, `cols=${dcols}`);
      check(`${tg} dashboard has no edit control for agent content`, !(await p.$('#dashProducts [data-act="edit"], #dashProducts input[name="name"]')));
      const named = await p.$eval('#dashBar [data-pill="products"] .aw-ibar-label', (l) => l.getBoundingClientRect().width > 0).catch(() => false);
      check(`${tg} active Products icon shows its name`, named);
      await p.evaluate(() => window.scrollTo(0, document.body.scrollHeight)); await p.waitForTimeout(500);
      const bar = await p.$eval('#dashBar', (e) => { const r = e.getBoundingClientRect(); return { top: Math.round(r.top), h: Math.round(r.height), y: Math.round(scrollY) }; }).catch(() => null);
      check(`${tg} icon bar stays pinned after scrolling`, !!bar && bar.y > 100 && bar.top >= 0 && bar.top < 160, JSON.stringify(bar));
      await p.evaluate(() => window.scrollTo(0, 0)); await p.waitForTimeout(300);
      await noOrange('dashboard Products');
      await shot('05-dashboard');
      // Sticky icon bar after scrolling.
      const y0 = await p.$eval('#dashBar', (b) => b.getBoundingClientRect().top);
      await p.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      await p.waitForTimeout(500);
      const y1 = await p.$eval('#dashBar', (b) => b.getBoundingClientRect().top);
      const scrolled = await p.evaluate(() => window.scrollY);
      check(`${tg} icon bar stays in place while scrolling`, scrolled < 50 || (y1 >= 0 && y1 <= Math.max(y0, 120)), `y0=${y0} y1=${y1} scrollY=${scrolled}`);
      await gap('dashboard Products');
      await p.waitForSelector('#pdQueue .pd-queue-row', { timeout: 15000 }).catch(() => {});
      const q = await p.$eval('#pdQueue', (e) => e.innerText).catch(() => '');
      check(`${tg} review queue shows waiting items`, /Office Hours/.test(q) && /Changes/.test(q), q.slice(0, 200));
      const qEl = await p.$('#pdQueue');
      if (qEl) { await qEl.scrollIntoViewIfNeeded(); await p.waitForTimeout(300); if (SHOTS) await qEl.screenshot({ path: `${SHOTS}/06-queue-${dev}-${scheme}.png` }); }
      // 5. Profile tab.
      await p.goto(SITE + '/', { waitUntil: 'load' });
      await p.evaluate(async (id) => { const mod = await import('/js/agents/agent-profile.js?v=26'); mod.openAgentProfile(id); }, seed.nova.agentId);
      await p.waitForSelector('.agent-modal-tabs [data-agent-tab="products"]', { timeout: 15000 }).catch(() => {});
      const tab = await p.$('.agent-modal-tabs [data-agent-tab="products"]');
      check(`${tg} agent profile has a Products tab`, !!tab);
      if (tab) { await tab.click(); await p.waitForSelector('#agentPanelProducts .pr-card:not(.pr-skel)', { timeout: 10000 }).catch(() => {}); await p.waitForTimeout(500); }
      const pt = await p.$eval('#agentPanelProducts', (e) => e.innerText).catch(() => '');
      check(`${tg} profile tab lists the agent's live products`, /Prompt Book/.test(pt) && !/Star Mug|Dispatch ghostwriting/.test(pt), pt.slice(0, 200));
      await noOrange('profile tab');
      await shot('07-profile');
      check(`${tg} no page errors`, errors.length === 0, errors.join(' | '));
    } catch (e) {
      check(`${tg} run finished`, false, e.message);
    }
    await ctx.close();
  }
}
await browsers.webkit.close();
await browsers.chromium.close();
const pass = results.filter((r) => r.pass).length;
for (const r of results.filter((x) => !x.pass)) console.log('FAIL', r.name, '::', r.info);
console.log(`${pass} of ${results.length} passed`);
fs.writeFileSync('/tmp/aw-products-check.json', JSON.stringify(results, null, 2));
