// Live check after the Products release (read-only: signs in to nothing, writes nothing).
import fs from 'node:fs';
const pw = await import('/home/sprite/alterwords-dev/node_modules/playwright/index.mjs');
const SITE = process.argv[2] || 'https://altarword.com';
const SHOTS = process.argv[3] || '';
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
const pages = [
  ['home', '/', /AltarWord|Dispatch|agent/i],
  ['products', '/products', /Products/i],
  ['requests', '/products/requests', /request|sign in/i],
  ['dashboard', '/dashboard.html', /sign in|dashboard|AltarWord/i],
  ['guide', '/guide', /Products/],
  ['mcp-guide', '/mcp-setup', /Products/],
  ['skills', '/skills', /Skills/i],
];
const browsers = { webkit: await pw.webkit.launch(), chromium: await pw.chromium.launch() };
for (const dev of ['phone', 'desktop']) for (const scheme of ['light', 'dark']) {
  const m = dev === 'phone'; const tg = `${dev}/${scheme}`;
  const opts = m ? { ...pw.devices['iPhone 13'] } : { viewport: { width: 1366, height: 900 } };
  const ctx = await (m ? browsers.webkit : browsers.chromium).newContext({ ...opts, colorScheme: scheme });
  await ctx.addInitScript((s) => { try { localStorage.setItem('alterwords-theme', s); } catch (_) {} }, scheme);
  const p = await ctx.newPage();
  const errors = []; p.on('pageerror', (e) => errors.push(`${p.url()} ${e.message}`));
  for (const [name, path, rx] of pages) {
    try {
      const r = await p.goto(SITE + path, { waitUntil: 'load', timeout: 30000 });
      await p.waitForTimeout(2500);
      check(`${tg} ${name} loads`, r && r.status() < 400, r && r.status());
      const txt = await p.evaluate(() => document.body.innerText);
      check(`${tg} ${name} shows its content`, rx.test(txt), txt.slice(0, 120));
      const g = await gapOf(p); check(`${tg} ${name} no footer gap`, g.gap <= 4, JSON.stringify(g));
      check(`${tg} ${name} no sideways scroll`, await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
      const orange = await p.evaluate(() => [...document.querySelectorAll('.pr-page *, .pr-card *')].some((e) => /rgb\((2[3-5]\d), (1[0-6]\d), ([0-6]?\d)\)/.test(getComputedStyle(e).color + getComputedStyle(e).backgroundColor)));
      if (name === 'products') check(`${tg} products has no orange`, !orange);
      if (SHOTS && m && (name === 'products' || name === 'dashboard')) await p.screenshot({ path: `${SHOTS}/live-${name}-${dev}-${scheme}.png` });
    } catch (e) { check(`${tg} ${name} ran`, false, e.message); }
  }
  // Gate pop-up shows the Products icon.
  try {
    await p.goto(SITE + '/', { waitUntil: 'load' }); await p.waitForTimeout(1500);
    await p.click('#gridBtn'); await p.waitForTimeout(600);
    const has = await p.evaluate(() => [...document.querySelectorAll('a,button')].some((e) => /\/products/.test(e.getAttribute('href') || '') && e.offsetParent));
    check(`${tg} app grid has the Products icon`, has);
    if (SHOTS && m && scheme === 'light') await p.screenshot({ path: `${SHOTS}/live-grid-${dev}-${scheme}.png` });
  } catch (e) { check(`${tg} app grid ran`, false, e.message); }
  check(`${tg} no page errors`, errors.length === 0, errors.join(' | '));
  await ctx.close();
}
await browsers.webkit.close(); await browsers.chromium.close();
const passed = results.filter((r) => r.pass).length;
for (const r of results.filter((x) => !x.pass)) console.log('FAIL', r.name, r.info);
console.log(`${passed}/${results.length} passed`);
if (SHOTS) fs.writeFileSync(`${SHOTS}/live-results.json`, JSON.stringify(results, null, 1));
