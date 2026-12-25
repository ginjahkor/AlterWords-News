// Real comment on the first post of a site, through the page (iPhone 13 WebKit, typing into the comment box).
// Prints the commentPost response so the test comment can be removed afterwards. Uses the App Check debug token.
// TOKEN_FILE=... node tests/preview/comment-probe.mjs <site>
import fs from 'node:fs';
const pw = await import('/home/sprite/alterwords-dev/node_modules/playwright/index.mjs');
const SITE = process.argv[2] || 'https://ginjah-x--packs-preview-epy9qmnr.web.app';
const SHOT = process.env.SHOT || '';
const b = await pw.webkit.launch();
const ctx = await b.newContext({ ...pw.devices['iPhone 13'] });
if (process.env.TOKEN_FILE) await ctx.addInitScript((t) => { self.FIREBASE_APPCHECK_DEBUG_TOKEN = t; }, fs.readFileSync(process.env.TOKEN_FILE, 'utf8').trim());
const p = await ctx.newPage();
const out = { responses: [] };
p.on('response', async (r) => {
  if (/commentPost/.test(r.url()) && r.request().method() === 'POST') out.responses.push({ status: r.status(), body: (await r.text().catch(() => '')).slice(0, 400) });
});
await p.goto(SITE + '/', { waitUntil: 'load' });
await p.waitForSelector('.x-action-btn.reply', { timeout: 25000 });
await p.waitForTimeout(4000);
const unit = p.locator('.x-action-btn.reply').first();
out.postId = await p.evaluate(() => document.querySelector('.x-action-btn.reply').closest('[data-post-id]')?.dataset.postId || '');
await unit.click();
const input = p.locator('.x-inline-comments-drawer.open .x-comment-input').first();
await input.waitFor({ timeout: 10000 });
const scaleBefore = await p.evaluate(() => window.visualViewport?.scale || 1);
await input.tap();
await p.waitForTimeout(600);
out.zoomAfterTap = await p.evaluate(() => window.visualViewport?.scale || 1);
out.zoomBefore = scaleBefore;
out.fontSize = await input.evaluate((e) => getComputedStyle(e).fontSize);
await input.type('Test comment from the preview check, will be removed', { delay: 10 });
await p.locator('.x-inline-comments-drawer.open .x-comment-submit-btn').first().click();
await p.waitForTimeout(7000);
out.shownAfter = await p.locator('.x-inline-comments-drawer.open .x-comments-scroll-list').first().innerText().catch(() => '');
out.shownAfter = out.shownAfter.slice(-200);
if (SHOT) await p.screenshot({ path: SHOT });
console.log(JSON.stringify(out, null, 1));
await b.close();
