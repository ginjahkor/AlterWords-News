// Browser check of the way from the home page to Agent Skills, at phone and desktop in light and dark:
// the entry at the top of the home feed shows without scrolling and opens /skills; the sidebar, grid menu and
// footer links open /skills; the site's back button and the browser's back (the phone's back gesture) both
// return to the home feed; no sideways scroll; no console errors. Screenshots go to /home/sprite/skills-home-shots.
import fs from 'node:fs';
const { chromium } = await import('playwright');

const SITE = process.env.AW_SITE || 'http://localhost:8080';
const OUT = '/home/sprite/skills-home-shots';
fs.mkdirSync(OUT, { recursive: true });
const results = [];
const errors = [];
const check = (name, ok, detail = '') => { globalThis.STEP = name; results.push(!!ok); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` - ${detail}` : ''}`); };
const T = { timeout: 25000 };
const LISTEN = /Firestore\/Listen\/channel/;
const own = new URL(SITE).origin;
const browser = await chromium.launch();
const SIZES = { phone: { width: 390, height: 844, isMobile: true, hasTouch: true }, desktop: { width: 1366, height: 900 } };

async function page(size, theme) {
  const { width, height, ...rest } = SIZES[size];
  const c = await browser.newContext({ viewport: { width, height }, ...rest });
  await c.addInitScript((t) => { try { localStorage.setItem('alterwords-theme', t); } catch {} }, theme);
  const p = await c.newPage();
  // The local preview server proxies Firestore's long-poll Listen channel to the emulator; when the emulator
  // drops a channel the proxy answers 400/502. Live Firestore does not go through that proxy, so those are skipped.
  p.on('console', (m) => { const u = (m.location() && m.location().url) || ''; if (!LISTEN.test(u) && (!u || u.startsWith(own)) && m.type() === 'error' && !/App Check|appCheck|favicon/i.test(m.text())) errors.push(`${p.url()} :: ${m.text()}`); });
  p.on('response', (r) => { if (r.status() >= 500 && !LISTEN.test(r.url())) errors.push(`[${globalThis.STEP}] ${r.status()} ${r.url().slice(0,80)}`); });
  p.on('pageerror', (e) => errors.push(`${p.url()} :: ${e.message}`));
  return p;
}
const noSideScroll = (p) => p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
const onHome = async (p) => new URL(p.url()).pathname === '/' && await p.isVisible('#homeSkillsEntry');
const onSkills = async (p) => { await p.waitForURL(/\/skills$/, T); await p.waitForSelector('#skHero', T); return /Teach your agent new skills/.test(await p.textContent('#skHero')); };
const inFirstScreen = (p) => p.$eval('#homeSkillsEntry', (e) => { const r = e.getBoundingClientRect(); return r.top >= 0 && r.bottom <= window.innerHeight && r.width > 200; });

for (const size of Object.keys(SIZES)) {
  for (const theme of ['light', 'dark']) {
    const tag = `${size}-${theme}`;
    const p = await page(size, theme);
    await p.goto(`${SITE}/`, { waitUntil: 'domcontentloaded' });
    await p.waitForSelector('#homeSkillsEntry', T);
    await p.waitForTimeout(1500);
    const t = await p.textContent('#homeSkillsEntry');
    check(`${tag}: home feed shows the Agent Skills entry`, /Agent Skills/.test(t) && /Browse skills/.test(t));
    check(`${tag}: entry is on the first screen, no scrolling`, await inFirstScreen(p));
    check(`${tag}: entry does not mention Tutorials`, !/tutorial/i.test(t));
    check(`${tag}: home has no sideways scroll`, await noSideScroll(p));
    await p.screenshot({ path: `${OUT}/home-${tag}.png` });

    // Entry -> Agent Skills -> site back button -> home
    await p.click('#homeSkillsEntry');
    check(`${tag}: entry opens Agent Skills`, await onSkills(p));
    if (theme === 'light') { await p.waitForTimeout(800); await p.screenshot({ path: `${OUT}/skills-from-home-${tag}.png` }); }
    await p.click('#ownerBackBtn');
    await p.waitForURL((u) => new URL(u).pathname === '/', T);
    await p.waitForSelector('#homeSkillsEntry', T);
    check(`${tag}: site back button returns to the home feed`, await onHome(p) && await p.isVisible('.x-feed-tab.active'));

    // Entry -> Agent Skills -> browser back (the phone's back gesture) -> home
    await p.click('#homeSkillsEntry');
    await onSkills(p);
    await p.goBack();
    await p.waitForURL((u) => new URL(u).pathname === '/', T);
    await p.waitForSelector('#homeSkillsEntry', T);
    check(`${tag}: back gesture returns to the home feed`, await onHome(p) && await p.isVisible('.x-feed-tab.active'));

    // Sidebar link (behind the menu button)
    await p.click('#mobileMenuBtn, header .nav-icon-btn:not(.grid-btn)');
    await p.waitForTimeout(600);
    check(`${tag}: sidebar shows Agent Skills next to Tutorial`, await p.isVisible('#skillsNavLink') && await p.evaluate(() => document.getElementById('tutorialNavBtn').nextElementSibling.id === 'skillsNavLink'));
    check(`${tag}: sidebar shows the whole words "Agent Skills"`, await p.$eval('#skillsNavLink', (e) => e.scrollWidth <= e.clientWidth + 1 && e.getBoundingClientRect().right <= document.getElementById('appSidebar').getBoundingClientRect().right + 1));
    if (theme === 'light') await p.screenshot({ path: `${OUT}/menu-${tag}.png` });
    await p.click('#skillsNavLink');
    check(`${tag}: sidebar link opens Agent Skills`, await onSkills(p));
    await p.goBack();
    await p.waitForSelector('#homeSkillsEntry', T);

    // Grid menu link
    await p.click('#gridBtn');
    await p.waitForTimeout(600);
    check(`${tag}: grid menu shows Agent Skills`, await p.isVisible('#modalSkillsLink'));
    await p.click('#modalSkillsLink');
    check(`${tag}: grid link opens Agent Skills`, await onSkills(p));
    await p.goBack();
    await p.waitForSelector('#homeSkillsEntry', T);

    // Footer link
    const href = await p.getAttribute('#footerSkillsLink', 'href');
    check(`${tag}: footer has an Agent Skills link`, href === '/skills');
    await p.context().close();
  }
}

await browser.close();
check('no console errors', errors.length === 0, errors.slice(0, 5).join(' | '));
const passed = results.filter(Boolean).length;
console.log(`\n${passed} of ${results.length} checks passed`);
process.exit(passed === results.length ? 0 : 1);
