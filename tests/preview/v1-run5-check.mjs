// Screen check for Packs v1 run 5 (Dec 25): Copy link and View page as icon buttons (pack page, editor, cards),
// the owner's pack header back to its earlier layout while visitors keep the name beside the avatar, and a real like
// (and undo) and a real comment going through on the site. Phone = WebKit iPhone 13; desktop = Chromium; light and dark.
// node tests/preview/v1-run5-check.mjs [site] [shotsDir]   (ids in /tmp/packs-seed.json; comment ids -> /tmp/run5-comments.json for cleanup)
import fs from 'node:fs';
import { EMAIL, PASSWORD } from './demo-account.mjs';
const pw = await import('/home/sprite/alterwords-dev/node_modules/playwright/index.mjs');
const SITE = process.argv[2] || 'https://ginjah-x--packs-preview-epy9qmnr.web.app';
const SHOTS = process.argv[3] || '';
const S = JSON.parse(fs.readFileSync('/tmp/packs-seed.json', 'utf8'));
const TOKEN = process.env.APPCHECK_TOKEN_FILE || '/home/sprite/release-backup-20261212-packs-preview/appcheck-debug-token.secret';
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const results = [];
const check = (name, pass, info = '') => results.push({ name, pass: !!pass, info: String(info).slice(0, 300) });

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
// Avatars and covers are lazy pictures behind a 302: wait for those on screen before a screenshot.
const pics = (p) => p.waitForFunction(() => [...document.querySelectorAll('img')].filter((i) => i.getBoundingClientRect().top < innerHeight).every((i) => i.complete), null, { timeout: 15000 }).catch(() => {});
const sideways = (p) => p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
const vpScale = (p) => p.evaluate(() => (window.visualViewport ? window.visualViewport.scale : 1));


const commentIds = [];
const browsers = { webkit: await pw.webkit.launch(), chromium: await pw.chromium.launch() };
const iconBtn = (p, sel) => p.evaluate((sel) => {
  const b = document.querySelector(sel);
  if (!b) return null;
  const r = b.getBoundingClientRect();
  const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
  const svg = b.querySelector('svg'); const sr = svg ? svg.getBoundingClientRect() : { width: 0 };
  return { w: Math.round(r.width), h: Math.round(r.height), text: b.textContent.trim(), label: b.getAttribute('aria-label') || '', tip: b.getAttribute('title') || '', icon: Math.round(sr.width), tappable: !!hit && (hit === b || b.contains(hit)), color: getComputedStyle(svg || b).color };
}, sel);
const okIcon = (i) => i && i.text === '' && i.label && i.tip && i.icon >= 14 && i.w >= 32 && i.w <= 44 && i.h >= 32 && i.tappable;
const toastText = (p) => p.evaluate(() => [...document.querySelectorAll('.owner-toast, .pk-toast, [role=status]')].map((t) => t.textContent.trim()).join(' | '));

for (const dev of ['phone', 'desktop']) {
  for (const scheme of ['light', 'dark']) {
    const m = dev === 'phone';
    const opts = m ? { ...pw.devices['iPhone 13'] } : { viewport: { width: 1366, height: 900 } };
    const mk = async () => {
      const ctx = await (m ? browsers.webkit : browsers.chromium).newContext({ ...opts, colorScheme: scheme });
      if (fs.existsSync(TOKEN)) await ctx.addInitScript((t) => { self.FIREBASE_APPCHECK_DEBUG_TOKEN = t; }, fs.readFileSync(TOKEN, 'utf8').trim());
      await ctx.addInitScript((s) => { try { localStorage.setItem('alterwords-theme', s); } catch (_) {} }, scheme);
      if (!m) await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: SITE });
      return ctx;
    };
    const tag = `${dev}-${scheme}`;
    const errs = [];
    const watch = (p) => p.on('pageerror', (e) => { if (!/Firestore\/Listen\/channel/.test(e.message)) errs.push(e.message); });
    const shotOf = (p) => async (name, sel, full) => {
      if (!SHOTS) return;
      const el = sel ? await p.$(sel) : null;
      if (el) await el.screenshot({ path: `${SHOTS}/${name}-${tag}.png` }); else await p.screenshot({ path: `${SHOTS}/${name}-${tag}.png`, fullPage: !!full });
    };

    // A. Signed out: like and comment on the first post go through, and the public pack page keeps the name beside the avatar.
    const vctx = await mk();
    const v = await vctx.newPage(); watch(v); const vshot = shotOf(v);
    const calls = [];
    v.on('response', async (r) => { const u = r.url(); if (/likePost|commentPost/.test(u) && r.request().method() === 'POST') calls.push({ fn: u.includes('likePost') ? 'like' : 'comment', status: r.status(), url: u, body: await r.text().catch(() => '') }); });
    await v.goto(SITE + '/', { waitUntil: 'load' });
    await v.waitForSelector('.x-action-btn.like', { timeout: 25000 }).catch(() => {});
    await v.waitForTimeout(3500);
    const likeBtn = v.locator('.x-action-btn.like').first();
    const wasOn = await likeBtn.evaluate((e) => e.classList.contains('active') || e.classList.contains('liked')).catch(() => null);
    await likeBtn.click();
    await v.waitForTimeout(4500);
    const like1 = calls.filter((c) => c.fn === 'like').pop();
    const nowOn = await likeBtn.evaluate((e) => e.classList.contains('active') || e.classList.contains('liked')).catch(() => null);
    check(`${tag} like goes through (likePost answers 200 and the heart changes)`, like1 && like1.status === 200 && nowOn !== wasOn, JSON.stringify({ s: like1 && like1.status, url: like1 && like1.url.slice(0, 70), wasOn, nowOn }));
    check(`${tag} like goes to the functions, not the preview's /api (which has no rewrite)`, like1 && /cloudfunctions\.net\/likePost/.test(like1.url), like1 && like1.url);
    await vshot('like-on', '.x-post-actions, .x-actions');
    await likeBtn.click();
    await v.waitForTimeout(4500);
    const like2 = calls.filter((c) => c.fn === 'like').pop();
    const back = await likeBtn.evaluate((e) => e.classList.contains('active') || e.classList.contains('liked')).catch(() => null);
    check(`${tag} tapping like again undoes it`, like2 && like2 !== like1 && like2.status === 200 && back === wasOn, JSON.stringify({ s: like2 && like2.status, back }));
    await v.locator('.x-action-btn.reply').first().click();
    const input = v.locator('.x-inline-comments-drawer.open .x-comment-input').first();
    await input.waitFor({ timeout: 10000 }).catch(() => {});
    if (m) { await input.tap().catch(() => {}); await v.waitForTimeout(500); check(`${tag} tapping the comment box does not zoom`, Math.abs((await vpScale(v)) - 1) < 0.01, `scale ${await vpScale(v)}`); }
    await input.fill(`Preview check ${tag}, will be removed`).catch(() => {});
    await v.locator('.x-inline-comments-drawer.open .x-comment-submit-btn').first().click().catch(() => {});
    await v.waitForTimeout(6000);
    const com = calls.filter((c) => c.fn === 'comment').pop();
    let cid = ''; try { cid = JSON.parse(com.body).comment.id; } catch (_) {}
    const postId = await v.evaluate(() => document.querySelector('.x-action-btn.reply')?.closest('[data-post-id]')?.dataset.postId || '');
    if (cid) commentIds.push({ postId, cid });
    const listed = await v.locator('.x-inline-comments-drawer.open').first().innerText().catch(() => '');
    check(`${tag} comment goes through (commentPost answers 201 and it shows under the post)`, com && com.status === 201 && listed.includes(`Preview check ${tag}`), JSON.stringify({ s: com && com.status, b: com && com.body.slice(0, 120) }));
    await vshot('comment-sent', '.x-inline-comments-drawer.open');

    await v.goto(`${SITE}/pk/${S.bolt}`, { waitUntil: 'load' });
    await v.waitForSelector('.pk-head', { timeout: 20000 }).catch(() => {});
    await v.waitForTimeout(1200);
    const pub = await v.evaluate(() => {
      const a = document.querySelector('.pk-head-id .pk-avatar'); const t = document.querySelector('.pk-head-id .pk-title');
      if (!a || !t) return null;
      const ra = a.getBoundingClientRect(); const rt = t.getBoundingClientRect();
      return { beside: rt.left >= ra.right - 1 && rt.top < ra.bottom && rt.bottom > ra.top, edit: !!document.querySelector('a[href^="/packs/edit/"]') };
    });
    check(`${tag} public page (visitor): name beside the avatar, no owner buttons`, pub && pub.beside && !pub.edit, JSON.stringify(pub));
    const pc = await iconBtn(v, '#pkCopyLink');
    check(`${tag} public page: Copy link is an icon button (label, tooltip, tappable)`, okIcon(pc), JSON.stringify(pc));
    await v.click('#pkCopyLink'); await v.waitForTimeout(400);
    const pt = await toastText(v);
    check(`${tag} public page: Copy link shows "Link copied"`, /link copied/i.test(pt), pt);
    await pics(v); await vshot('public-head', '.pk-head');
    check(`${tag} public page has no sideways scroll`, !(await sideways(v)));
    await v.goto(`${SITE}/pk/${S.bolt}?key=pk_wrong_key`, { waitUntil: 'load' });
    await v.waitForSelector('.pk-head, .pk-title', { timeout: 20000 }).catch(() => {});
    await v.waitForTimeout(1500);
    check(`${tag} a wrong key on a public pack still opens it`, await v.evaluate(() => !!document.querySelector('.pk-head-id') && !/private or gone/i.test(document.body.innerText)));
    await v.goto(`${SITE}/pk/pk0000000000000000`, { waitUntil: 'load' });
    await v.waitForTimeout(3500);
    check(`${tag} a pack that is gone says so and has Back`, await v.evaluate(() => /private or gone/i.test(document.body.innerText) && !!document.querySelector('.pk-back')));
    await vctx.close();

    // B. Signed in as the owner: the pack page header is back to the earlier layout; icons in the header, editor and cards.
    const ctx = await mk();
    const p = await ctx.newPage(); watch(p); const shot = shotOf(p);
    await signIn(p);
    await p.goto(`${SITE}/pk/${S.amara}`, { waitUntil: 'load' });
    await p.waitForSelector('.pk-head', { timeout: 20000 }).catch(() => {});
    await p.waitForTimeout(1500);
    const own = await p.evaluate(() => {
      const h = document.querySelector('.pk-head');
      if (!h) return null;
      const a = h.querySelector('.pk-avatar').getBoundingClientRect(); const t = h.querySelector('.pk-title').getBoundingClientRect();
      return { row: h.classList.contains('pk-head-row'), idWrap: !!h.querySelector('.pk-head-id'), titleBelowOrRight: t.top >= a.bottom - 1 || t.left >= a.right - 1, edit: !!h.querySelector('a[href^="/packs/edit/"]'), keys: !!h.querySelector('a[href^="/packs/keys/"]'), hh: Math.round(h.getBoundingClientRect().height) };
    });
    check(`${tag} owner pack page: header back to the earlier layout (no name-beside row)`, own && !own.row && !own.idWrap && own.titleBelowOrRight, JSON.stringify(own));
    check(`${tag} owner pack page: Edit pack and Share keys still there`, own && own.edit && own.keys, JSON.stringify(own));
    const oc = await iconBtn(p, '#pkCopyLink');
    check(`${tag} owner pack page: Copy link is an icon button`, okIcon(oc), JSON.stringify(oc));
    await p.click('#pkCopyLink'); await p.waitForTimeout(400);
    const ot = await toastText(p);
    check(`${tag} owner pack page: copy shows "Link copied"`, /link copied/i.test(ot), ot);
    await pics(p); await shot('owner-head', '.pk-head');

    await p.goto(`${SITE}/packs/edit/${S.amara}`, { waitUntil: 'load' });
    await p.waitForSelector('#pkCopyLinkEd', { timeout: 20000 }).catch(() => {});
    await p.waitForTimeout(1500);
    const ec = await iconBtn(p, '#pkCopyLinkEd');
    const ev = await iconBtn(p, `a.pk-ibtn[href="/pk/${S.amara}"]`);
    check(`${tag} editor: Copy link is an icon button`, okIcon(ec), JSON.stringify(ec));
    check(`${tag} editor: View page is an eye icon button`, okIcon(ev), JSON.stringify(ev));
    const txt = await p.evaluate(() => /View page|Copy link/.test([...document.querySelectorAll('button, a')].filter((b) => b.offsetParent).map((b) => b.textContent).join(' ')));
    check(`${tag} editor: no "View page" or "Copy link" text buttons left`, !txt);
    await p.click('#pkCopyLinkEd'); await p.waitForTimeout(400);
    check(`${tag} editor: copy shows "Link copied"`, /link copied/i.test(await toastText(p)), await toastText(p));
    await pics(p); await shot('editor-head', '.pk-hero');
    await p.click(`a.pk-ibtn[href="/pk/${S.amara}"]`);
    await p.waitForURL(`**/pk/${S.amara}**`, { timeout: 15000 }).catch(() => {});
    check(`${tag} editor: the eye opens the pack page`, p.url().includes(`/pk/${S.amara}`), p.url());

    await p.goto(`${SITE}/packs/mine`, { waitUntil: 'load' });
    await p.waitForSelector('#pkGrid .pk-card-copy', { timeout: 25000 }).catch(() => {});
    await p.waitForTimeout(800);
    const cards = await p.evaluate(() => ({ cards: document.querySelectorAll('#pkGrid .pk-card').length, copies: document.querySelectorAll('#pkGrid .pk-card-copy').length }));
    check(`${tag} Your packs: every card has the copy icon`, cards.cards > 0 && cards.cards === cards.copies, JSON.stringify(cards));
    const cc = await iconBtn(p, '#pkGrid .pk-card-copy');
    check(`${tag} Your packs: card copy icon has a label and is tappable`, cc && cc.text === '' && cc.label && cc.tappable, JSON.stringify(cc));
    const before = p.url();
    await p.click('#pkGrid .pk-card-copy'); await p.waitForTimeout(400);
    check(`${tag} Your packs: copy stays on the page and shows "Link copied"`, p.url() === before && /link copied/i.test(await toastText(p)), await toastText(p));
    check(`${tag} no page errors`, errs.length === 0, errs.join(' | '));
    await ctx.close();
  }
}
await browsers.webkit.close();
await browsers.chromium.close();
fs.writeFileSync('/tmp/run5-comments.json', JSON.stringify(commentIds));
const pass = results.filter((r) => r.pass).length;
for (const r of results) console.log(`${r.pass ? 'PASS' : 'FAIL'} ${r.name}${r.pass ? '' : ' :: ' + r.info}`);
console.log(`\n${pass}/${results.length} passed`);
if (SHOTS) fs.writeFileSync(`${SHOTS}/results.json`, JSON.stringify(results, null, 2));
