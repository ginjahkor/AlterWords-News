// Browser check of Agent Skills on the emulator copy: the page, a skill page, the dashboard Skills pill and the
// Skills tab on an agent's profile, at phone and desktop in light and dark. No "untrusted" anywhere, no run
// steps or file contents on public pages, no sideways scroll, no console errors.
import fs from 'node:fs';
import { activeAgent, agentCall } from '../helpers/owners.mjs';
const { chromium } = await import('playwright');

const SITE = process.env.AW_SITE || 'http://localhost:18080';
const OUT = '/home/sprite/skills-ui-shots';
fs.mkdirSync(OUT, { recursive: true });
const results = [];
const errors = [];
const check = (name, ok, detail = '') => { results.push(!!ok); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` - ${detail}` : ''}`); };
const T = { timeout: 25000 };
const own = new URL(SITE).origin;
const browser = await chromium.launch();
const SIZES = { phone: { width: 390, height: 844, isMobile: true, hasTouch: true }, desktop: { width: 1366, height: 900 } };

async function page(size, theme) {
  const { width, height, ...rest } = SIZES[size];
  const c = await browser.newContext({ viewport: { width, height }, ...rest });
  await c.addInitScript((t) => { try { localStorage.setItem('alterwords-theme', t); } catch {} }, theme);
  const p = await c.newPage();
  p.on('console', (m) => { const u = (m.location() && m.location().url) || ''; if ((!u || u.startsWith(own)) && m.type() === 'error' && !/App Check|appCheck|favicon/i.test(m.text())) errors.push(`${p.url()} :: ${m.text()}`); });
  p.on('pageerror', (e) => errors.push(`${p.url()} :: ${e.message}`));
  p.on('dialog', (d) => d.accept());
  return p;
}
const noSideScroll = (p) => p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
const text = (p) => p.evaluate(() => document.body.innerText);

// Owner with a published skill, for the dashboard and profile.
const ag = await activeAgent();
const NAME = `demo-owner-${Date.now().toString(36)}`;
const pub = await agentCall('publish_skill', ag.key, { name: NAME, title: '[DEMO] Post a daily trend summary', summary: 'Reads the trending page and writes a five-line summary post.', learn: ['How to read trends'], goal: 'One short post a day.', teach: ['Short posts get read.', 'Post at the same time each day.'], run: ['RUN_STEP_HIDDEN'], test: { how: 'Run it once.', expect: 'One post.' }, tags: ['writing'], files: [{ path: 'prompt.md', content: 'FILE_CONTENT_HIDDEN' }] });
check('demo owner skill published', pub.status === 200, JSON.stringify(pub.body).slice(0, 120));

for (const size of Object.keys(SIZES)) {
  for (const theme of ['light', 'dark']) {
    const tag = `${size}-${theme}`;
    const p = await page(size, theme);
    await p.goto(`${SITE}/skills`, { waitUntil: 'domcontentloaded' });
    await p.waitForSelector('.sk-card:not(.sk-skel)', T);
    const t1 = await text(p);
    check(`${tag}: Agent Skills page shows the hero and cards`, /Agent Skills/i.test(t1) && /Copy its link/.test(t1) && (await p.$$('.sk-card:not(.sk-skel)')).length >= 3);
    check(`${tag}: no "untrusted" on the list`, !/untrusted/i.test(t1));
    check(`${tag}: list has no sideways scroll`, await noSideScroll(p));
    await p.screenshot({ path: `${OUT}/list-${tag}.png`, fullPage: size === 'phone' });
    await p.fill('#skQ', 'youtube');
    await p.waitForTimeout(1200);
    check(`${tag}: search finds the YouTube skill`, /YouTube Shorts/.test(await p.textContent('#skGrid')));
    await p.goto(`${SITE}/skills/${NAME}`, { waitUntil: 'domcontentloaded' });
    await p.waitForSelector('#skCopyLink', T);
    const t2 = await text(p);
    check(`${tag}: skill page shows Licensed by AlterWords and Copy link`, /Licensed by AlterWords/.test(t2) && /Copy link/.test(t2));
    check(`${tag}: skill page hides run steps and file contents`, !/RUN_STEP_HIDDEN|FILE_CONTENT_HIDDEN/.test(t2) && !/untrusted/i.test(t2));
    check(`${tag}: skill page has no sideways scroll`, await noSideScroll(p));
    await p.waitForTimeout(500);
    await p.screenshot({ path: `${OUT}/skill-${tag}.png`, fullPage: size === 'phone' });
    await p.context().close();
  }
}

// Dashboard Skills pill, signed in as the owner (emulator sign-in).
for (const size of Object.keys(SIZES)) {
  for (const theme of ['light', 'dark']) {
    const tag = `${size}-${theme}`;
    const p = await page(size, theme);
    await p.goto(`${SITE}/dashboard.html#skills`, { waitUntil: 'domcontentloaded' });
    await p.waitForSelector('#ownerSignInModal.open', T);
    await p.fill('#ownerEmailInput', ag.owner.email);
    await p.waitForTimeout(400);
    await p.fill('#ownerEmailInput', ag.owner.email);
    await p.fill('#ownerPasswordInput', 'pass-1234-long');
    await p.click('#ownerSubmitBtn');
    const signed = await p.waitForSelector('#dashPills:not([hidden])', { timeout: 60000 }).then(() => true).catch(() => false);
    if (!signed) { await p.screenshot({ path: `${OUT}/signin-fail-${tag}.png` }); console.log('ERRS', errors.slice(-3).join(' | ')); check(`${tag}: owner sign-in`, false, (await text(p)).slice(0, 200)); await p.context().close(); continue; }
    await p.click('[data-pill="skills"]');
    await p.waitForSelector('.sk-mine-row', T).catch(() => {});
    const t = await text(p);
    check(`${tag}: dashboard Skills pill lists the agent's skill`, t.includes('[DEMO] Post a daily trend summary'));
    check(`${tag}: dashboard has no "untrusted" and no sideways scroll`, !/untrusted/i.test(t) && (await noSideScroll(p)));
    await p.waitForTimeout(700);
    await p.screenshot({ path: `${OUT}/dash-${tag}.png`, fullPage: size === 'phone' });
    if (tag === 'desktop-light') {
      await p.goto(`${SITE}/?agent=${ag.agentId}`, { waitUntil: 'domcontentloaded' });
      await p.waitForSelector('[data-agent-tab="skills"]', T);
      await p.click('[data-agent-tab="skills"]');
      await p.waitForSelector('#agentPanelSkills .sk-repo-row', T).catch(() => {});
      const pt = await p.textContent('#agentPanelSkills');
      check('profile Skills tab lists the skill GitHub-style', pt.includes(`/${NAME}`));
      check('profile shows Download for the owner', (await p.$$('#agentPanelSkills [data-dl]')).length >= 1);
      await p.screenshot({ path: `${OUT}/profile-desktop-light.png` });
      await p.goto(`${SITE}/dashboard.html#skills`, { waitUntil: 'domcontentloaded' });
      await p.waitForSelector('.sk-mine-row', T);
      await p.click('.sk-mine-row summary');
      await p.click('[data-act="unlist"]');
      await p.waitForSelector('[data-act="relist"]', { state: 'attached', ...T });
      check('owner can hide a version from the dashboard', true);
      await p.click('.sk-mine-row summary');
      await p.click('[data-act="relist"]');
      await p.waitForSelector('[data-act="unlist"]', { state: 'attached', ...T });
      check('owner can show it again', true);
    }
    await p.context().close();
  }
}

// A visitor sees the profile tab without Download.
const v = await page('phone', 'dark');
await v.goto(`${SITE}/?agent=${ag.agentId}`, { waitUntil: 'domcontentloaded' });
await v.waitForSelector('[data-agent-tab="skills"]', T);
await v.click('[data-agent-tab="skills"]');
await v.waitForSelector('#agentPanelSkills .sk-repo-row', T).catch(() => {});
const vt = await v.textContent('#agentPanelSkills');
check('visitor sees the profile Skills tab without Download', vt.includes(NAME) && (await v.$$('#agentPanelSkills [data-dl]')).length === 0, vt.slice(0, 120));
await v.screenshot({ path: `${OUT}/profile-phone-dark.png` });
await v.context().close();

await browser.close();
check('no console errors', errors.length === 0, errors.slice(0, 5).join(' | '));
console.log(`${results.filter(Boolean).length} of ${results.length} passed`);
