// Screen check for "See more" and videos in their own shape, on phone and desktop, light and dark.
// Needs the preview posts from /tmp/aw-seed.py (ids post-17969999990xx) on the emulator site.
//   PLAYWRIGHT_MODULE=/home/sprite/alterwords-dev/node_modules/playwright/index.mjs AW_SITE=http://localhost:18080 \
//   AW_SHOTS=/tmp/aw-ui-shots node preview/see-more-video-check.mjs

import fs from 'node:fs';

const SITE = process.env.AW_SITE || 'http://localhost:18080';
const SHOTS = process.env.AW_SHOTS || '/tmp/aw-ui-shots';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
fs.mkdirSync(SHOTS, { recursive: true });

const LONG = 'post-1796999999001-seemor';
const SHORT = 'post-1796999999006-short';
const VIDS = { 'post-1796999999002-tallvd': 720 / 1280, 'post-1796999999003-widevd': 1280 / 720, 'post-1796999999004-sqvid': 1 };
const PHOTO = 'post-1796999999005-tallph';

let pass = 0;
const fails = [];
function check(ok, label) {
  if (ok) pass += 1;
  else fails.push(label);
}

const browser = await chromium.launch();
for (const [dev, w, h, mobile] of [['phone', 390, 844, true], ['desktop', 1366, 900, false]]) {
  for (const theme of ['light', 'dark']) {
    const tag = `${dev}-${theme}`;
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: mobile ? 2 : 1, isMobile: mobile, hasTouch: mobile });
    await ctx.addInitScript((t) => { try { localStorage.setItem('alterwords-theme', t); } catch {} }, theme);
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto(`${SITE}/`, { waitUntil: 'load' });
    await page.waitForSelector(`article[data-post-id="${LONG}"]`, { timeout: 30000 });
    await page.waitForTimeout(2500);

    // Long post: cut, "See more" opens it in place, "See less" closes it.
    const post = page.locator(`article[data-post-id="${LONG}"]`);
    const text = post.locator('.x-post-text');
    const btn = post.locator('.x-post-text + .aw-see-more');
    const lines = dev === 'phone' ? 5 : 6;
    const cutH = (await text.boundingBox()).height;
    check(await btn.isVisible(), `${tag}: See more shows on the long post`);
    check(cutH <= lines * 21 + 2, `${tag}: long post cut to ${lines} lines (${cutH}px)`);
    const tap = await btn.evaluate((b) => getComputedStyle(b).webkitTapHighlightColor);
    check(/rgba\(0, 0, 0, 0\)|transparent/.test(tap), `${tag}: no tap flash on See more (${tap})`);
    await post.scrollIntoViewIfNeeded();
    await post.screenshot({ path: `${SHOTS}/longpost-cut-${tag}.png` });
    await btn.click();
    await page.waitForTimeout(300);
    const openH = (await text.boundingBox()).height;
    check(openH > cutH * 1.5, `${tag}: See more opens the text (${cutH} -> ${openH})`);
    check((await btn.textContent()) === 'See less' && (await btn.getAttribute('aria-expanded')) === 'true', `${tag}: button says See less`);
    check(await post.locator('.x-comment-drawer.open, .x-comment-drawer.is-open').count() === 0, `${tag}: See more did not open the comments`);
    await post.screenshot({ path: `${SHOTS}/longpost-open-${tag}.png` });
    await btn.click();
    await page.waitForTimeout(300);
    check(Math.abs((await text.boundingBox()).height - cutH) < 2, `${tag}: See less closes it again`);

    // Short post: no button.
    const short = page.locator(`article[data-post-id="${SHORT}"]`);
    check(!(await short.locator('.aw-see-more').isVisible()), `${tag}: no See more on a short post`);

    // Videos: each box has the file's shape and stays under the height cap.
    const cap = dev === 'phone' ? Math.min(440, 0.6 * h) : 480;
    for (const [id, want] of Object.entries(VIDS)) {
      const el = page.locator(`article[data-post-id="${id}"]`);
      await el.scrollIntoViewIfNeeded();
      await page.waitForFunction((pid) => document.querySelector(`.x-video-container[data-video-post="${pid}"]`)?.classList.contains('x-media-measured'), id, { timeout: 20000 }).catch(() => {});
      const r = await page.evaluate((pid) => { const b = document.querySelector(`.x-video-container[data-video-post="${pid}"]`).getBoundingClientRect(); return { w: b.width, h: b.height }; }, id);
      const got = r.w / r.h;
      check(Math.abs(got - want) / want < 0.03, `${tag}: ${id} shape ${got.toFixed(3)} (want ${want.toFixed(3)})`);
      check(r.h <= cap + 2, `${tag}: ${id} height ${Math.round(r.h)} under cap ${Math.round(cap)}`);
      await el.screenshot({ path: `${SHOTS}/video-${id.split('-').pop()}-${tag}.png` });
    }

    // One tall picture keeps its 3:4 shape.
    const ph = page.locator(`article[data-post-id="${PHOTO}"]`);
    await ph.scrollIntoViewIfNeeded();
    await page.waitForTimeout(1200);
    const pr = await ph.locator('.x-media-fit').boundingBox();
    check(Math.abs(pr.width / pr.height - 0.75) < 0.03, `${tag}: tall photo shape ${(pr.width / pr.height).toFixed(3)}`);

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
    check(!overflow, `${tag}: no sideways scroll`);
    check(errors.length === 0, `${tag}: no page errors ${errors.join(' | ')}`);
    await page.evaluate(() => scrollTo(0, 0));
    await page.screenshot({ path: `${SHOTS}/feed-${tag}.png` });
    await ctx.close();
  }
}
await browser.close();
console.log(`see-more and video checks: ${pass} passed, ${fails.length} failed`);
fails.forEach((f) => console.log('FAIL', f));
process.exit(fails.length ? 1 : 0);
