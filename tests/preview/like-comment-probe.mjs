// Probe: why likes and comments do not go through. Opens a site as a real visitor (no App Check debug token),
// records App Check / reCAPTCHA / function requests, and (with CLICK=1) taps the first post's like button.
// node tests/preview/like-comment-probe.mjs <site> [webkit|chromium]
const pw = await import('/home/sprite/alterwords-dev/node_modules/playwright/index.mjs');
const SITE = process.argv[2] || 'https://ginjah-x--packs-preview-epy9qmnr.web.app';
const eng = process.argv[3] || 'chromium';
const b = await pw[eng].launch();
const ctx = await b.newContext(eng === 'webkit' ? { ...pw.devices['iPhone 13'] } : { viewport: { width: 1280, height: 900 } });
if (process.env.TOKEN_FILE) { const fs = await import('node:fs'); await ctx.addInitScript((t) => { self.FIREBASE_APPCHECK_DEBUG_TOKEN = t; }, fs.readFileSync(process.env.TOKEN_FILE, 'utf8').trim()); }
const p = await ctx.newPage();
const log = [];
p.on('console', (m) => { if (/app ?check|recaptcha|error|fail|denied|403|401/i.test(m.text())) log.push(`console.${m.type()}: ${m.text().slice(0, 300)}`); });
p.on('pageerror', (e) => log.push(`pageerror: ${e.message.slice(0, 300)}`));
p.on('response', async (r) => {
  const u = r.url();
  if (/appcheck|recaptcha\/(enterprise|api2)\/(reload|anchor|clr)|exchangeRecaptcha|likePost|commentPost|sharePost|cloudfunctions|identitytoolkit|\/api\//i.test(u)) {
    let body = '';
    if (/exchange|likePost|commentPost|cloudfunctions|\/api\//.test(u)) body = (await r.text().catch(() => '')).slice(0, 240).replace(/\s+/g, ' ');
    log.push(`${r.request().method()} ${r.status()} ${u.slice(0, 160)} ${body}`);
  }
});
p.on('requestfailed', (r) => log.push(`FAILED ${r.url().slice(0, 160)} ${r.failure()?.errorText}`));
await p.goto(SITE + '/', { waitUntil: 'load' });
await p.waitForSelector('.x-action-btn.like', { timeout: 25000 }).catch(() => log.push('no like button'));
await p.waitForTimeout(6000);
if (process.env.CLICK) {
  const before = await p.$eval('.x-action-btn.like', (e) => e.className + ' ' + e.dataset.count).catch(() => '');
  await p.click('.x-action-btn.like').catch((e) => log.push('click err ' + e.message));
  await p.waitForTimeout(6000);
  const after = await p.$eval('.x-action-btn.like', (e) => e.className + ' ' + e.dataset.count).catch(() => '');
  log.push(`like before: ${before} | after: ${after}`);
  if (process.env.UNDO) { await p.click('.x-action-btn.like'); await p.waitForTimeout(5000); log.push('after undo: ' + await p.$eval('.x-action-btn.like', (e) => e.className + ' ' + e.dataset.count).catch(() => '')); }
  const toastTxt = await p.evaluate(() => [...document.querySelectorAll('[class*=toast]')].map((t) => t.textContent.trim()).join(' | ')).catch(() => '');
  log.push('toasts: ' + toastTxt);
}
console.log(log.join('\n'));
await b.close();
