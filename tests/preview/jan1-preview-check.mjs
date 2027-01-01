// Jan 1, 2027 preview check (AW-52): signed out + signed in, phone (WebKit iPhone 13) + desktop (Chromium), light + dark.
// Signed in uses a [TEST] account; App Check uses a registered debug token. The only writes are one like/unlike and one
// [TEST] comment on the first post, done once (desktop light, signed out), and removed afterwards by the cleanup step.
// Usage: node jan1-preview-check.mjs <site> <outdir> <secretsdir>
import fs from 'node:fs';
const pw = await import('/home/sprite/alterwords-dev/node_modules/playwright/index.mjs');
const [SITE, OUT, SEC] = process.argv.slice(2);
const acct = JSON.parse(fs.readFileSync(`${SEC}/account.secret.json`, 'utf8'));
const debugToken = fs.readFileSync(`${SEC}/appcheck.secret`, 'utf8').trim();
fs.mkdirSync(OUT, { recursive: true });

const outPages = [['home', '/'], ['dashboard', '/dashboard'], ['agents', '/agents'], ['tutorials', '/tutorials'], ['packs', '/packs'], ['products', '/products'], ['skills', '/skills'], ['signin-first', '/packs/new']];
const inPages = [['dashboard', '/dashboard'], ['packs', '/packs'], ['products', '/products'], ['packs-new', '/packs/new']];
const res = [];
const probe = {};

async function visit(p, errs, name, path, dev, scheme, who) {
  errs.length = 0;
  const r = await p.goto(SITE + path, { waitUntil: 'load', timeout: 45000 }).catch(() => null);
  await p.waitForTimeout(3500);
  const info = await p.evaluate(() => ({
    url: location.pathname + location.hash + location.search,
    title: document.title,
    sideways: document.documentElement.scrollWidth > window.innerWidth + 1,
    notFound: /not found|404/i.test(document.title) || /page (was )?not found/i.test(document.body.innerText.slice(0, 800)),
    back: [...document.querySelectorAll('a,button')].filter(e => /^\s*(←\s*)?back\b/i.test(e.textContent || '') || /back/i.test(e.getAttribute('aria-label') || '')).length,
    owner: document.querySelector('a[data-aw-icon="agents"]')?.getAttribute('href') || null,
  }));
  await p.screenshot({ path: `${OUT}/${who}-${name}-${dev}-${scheme}.png` });
  res.push({ who, name, dev, scheme, status: r && r.status(), ...info, errors: errs.slice() });
}

async function likeAndComment(p) {
  await p.goto(SITE + '/', { waitUntil: 'load' });
  await p.waitForSelector('.x-post-unit .x-post[data-post-id]', { timeout: 30000 });
  const unit = p.locator('.x-post-unit').first();
  const post = unit.locator('.x-post').first();
  probe.postId = await post.getAttribute('data-post-id');
  const likeBtn = post.locator('.x-action-btn.like').first();
  const num = async () => Number(((await likeBtn.textContent()) || '').replace(/\D/g, '') || 0);
  probe.likesBefore = await num();
  await likeBtn.click(); await p.waitForTimeout(3500); probe.likesAfterLike = await num();
  await likeBtn.click(); await p.waitForTimeout(3500); probe.likesAfterUnlike = await num();
  await post.locator('.x-action-btn.reply').first().click();
  await p.waitForTimeout(2000);
  const box = unit.locator('.x-comment-input').first();
  await box.fill('[TEST] Jan 1 preview check, will be deleted');
  await unit.locator('.x-comment-submit-btn').first().click();
  await p.waitForTimeout(5000);
  probe.commentShown = await p.locator('text=[TEST] Jan 1 preview check').count();
  await p.screenshot({ path: `${OUT}/probe-like-comment.png` });
}

for (const [dev, engine, opts] of [['phone', pw.webkit, pw.devices['iPhone 13']], ['desktop', pw.chromium, { viewport: { width: 1366, height: 900 } }]]) {
  const b = await engine.launch();
  for (const scheme of ['light', 'dark']) {
    const ctx = await b.newContext({ ...opts, colorScheme: scheme });
    await ctx.addInitScript(([s, t]) => { try { localStorage.setItem('alterwords-theme', s); } catch (_) {} self.FIREBASE_APPCHECK_DEBUG_TOKEN = t; }, [scheme, debugToken]);
    const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
    for (const [name, path] of outPages) await visit(p, errs, name, path, dev, scheme, 'out');
    if (dev === 'desktop' && scheme === 'light') { try { await likeAndComment(p); } catch (e) { probe.error = String(e.message || e); } }
    // sign in through the site's own modal
    try {
      await p.goto(SITE + '/dashboard', { waitUntil: 'load' }); await p.waitForTimeout(2500);
      if (!(await p.locator('#ownerEmailInput').isVisible().catch(() => false))) await p.locator('#dashSignInBtn').click({ timeout: 8000 });
      await p.fill('#ownerEmailInput', acct.email); await p.fill('#ownerPasswordInput', acct.password);
      await p.click('#ownerSubmitBtn'); await p.waitForTimeout(6000);
      for (const [name, path] of inPages) await visit(p, errs, name, path, dev, scheme, 'in');
    } catch (e) { res.push({ who: 'in', dev, scheme, signInError: String(e.message || e) }); }
    await ctx.close();
  }
  await b.close();
}
fs.writeFileSync(`${OUT}/results.json`, JSON.stringify({ res, probe }, null, 1));
console.log(JSON.stringify(probe));
for (const r of res) console.log([r.who, r.name, r.dev, r.scheme, r.status, r.url, r.notFound ? 'NOTFOUND' : '', r.sideways ? 'SIDEWAYS' : '', 'back=' + r.back, r.errors?.length ? 'ERR:' + r.errors[0].slice(0, 80) : '', r.signInError || ''].join(' '));
