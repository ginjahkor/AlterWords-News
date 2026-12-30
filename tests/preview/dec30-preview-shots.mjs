// Dec 30 preview screenshots: home, Packs gallery, a "Sign in first" page (AW-12 Back link); phone (WebKit iPhone 13) + desktop (Chromium), light + dark. Read-only.
const pw = await import('/home/sprite/alterwords-dev/node_modules/playwright/index.mjs');
const SITE = process.argv[2], OUT = process.argv[3];
const pages = [['home', '/'], ['packs', '/packs'], ['signin-first', '/packs/new']];
const res = [];
for (const [dev, engine, opts] of [['phone', pw.webkit, pw.devices['iPhone 13']], ['desktop', pw.chromium, { viewport: { width: 1366, height: 900 } }]]) {
  const b = await engine.launch();
  for (const scheme of ['light', 'dark']) {
    const ctx = await b.newContext({ ...opts, colorScheme: scheme });
    await ctx.addInitScript((s) => { try { localStorage.setItem('alterwords-theme', s); } catch (_) {} }, scheme);
    const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
    for (const [name, path] of pages) {
      errs.length = 0;
      const r = await p.goto(SITE + path, { waitUntil: 'load', timeout: 45000 }).catch(e => null);
      await p.waitForTimeout(2500);
      const side = await p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
      const back = name === 'signin-first' ? await p.locator('a:has-text("Back")').count() : null;
      await p.screenshot({ path: `${OUT}/${name}-${dev}-${scheme}.png` });
      res.push({ name, dev, scheme, status: r && r.status(), sideways: side, back, errors: errs.slice() });
    }
    await ctx.close();
  }
  await b.close();
}
console.log(JSON.stringify(res, null, 1));
