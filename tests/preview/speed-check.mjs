// Phone-speed timings (CDP: 150 ms latency, 1.6 Mb/s down, 0.75 Mb/s up, CPU 4x slower, cache cleared each run).
//   A. signed out: tap Profile -> sign-in box open
//   B. signed in: open /dashboard.html -> dashboard content shown            (needs AW_EMAIL + AW_PASS)
//   C. a page that never shows the globe (?view=trending): load time and bytes over the network
//   D. home: bytes over the network
// Each is run 3 times; the median is printed.   Run: AW_PREVIEW=https://alterwords.online node tests/preview/speed-check.mjs

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const SITE = process.env.AW_PREVIEW || 'http://localhost:8080';
const RUNS = Number(process.env.AW_RUNS || 3);
const browser = await chromium.launch();
const med = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];

async function fresh() {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 150, downloadThroughput: (1.6 * 1024 * 1024) / 8, uploadThroughput: (750 * 1024) / 8 });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  let bytes = 0;
  cdp.on('Network.loadingFinished', (e) => (bytes += e.encodedDataLength || 0));
  return { ctx, page, cdp, bytes: () => bytes, reset: () => (bytes = 0) };
}

async function signedOutProfileTap() {
  const s = await fresh();
  await s.page.goto(`${SITE}/`, { waitUntil: 'load' });
  await s.page.waitForTimeout(6000); // a person reads the page for a few seconds before tapping
  await s.page.click('#gridBtn');
  await s.page.waitForSelector('#modalProfileBtn', { state: 'visible' });
  const t0 = Date.now();
  await s.page.click('#modalProfileBtn');
  await s.page.waitForSelector('#ownerSignInModal.open', { timeout: 30000 });
  const ms = Date.now() - t0;
  await s.ctx.close();
  return ms;
}

async function signedInDashboard() {
  const s = await fresh();
  await s.page.goto(`${SITE}/dashboard.html`, { waitUntil: 'domcontentloaded' });
  await s.page.waitForSelector('#ownerSignInModal.open', { timeout: 30000 });
  await s.page.fill('#ownerEmailInput', process.env.AW_EMAIL);
  await s.page.fill('#ownerPasswordInput', process.env.AW_PASS);
  await s.page.click('#ownerSubmitBtn');
  await s.page.waitForSelector('#dashSignedIn:not([hidden])', { timeout: 30000 });
  await s.page.goto(`${SITE}/?view=trending`, { waitUntil: 'domcontentloaded' });
  await s.page.waitForTimeout(4000);
  const t0 = Date.now();
  await s.page.goto(`${SITE}/dashboard.html`, { waitUntil: 'domcontentloaded' });
  // ready = signed-in area shown and its first list drawn (old: agents list, new: the open pill's page)
  await s.page.waitForFunction(() => {
    const on = document.querySelector('#dashSignedIn:not([hidden])');
    return on && on.querySelector('.owner-list, .owner-empty, .owner-code-inline');
  }, null, { timeout: 30000 });
  const ms = Date.now() - t0;
  await s.ctx.close();
  return ms;
}

async function pageLoad(path) {
  const s = await fresh();
  const t0 = Date.now();
  await s.page.goto(`${SITE}${path}`, { waitUntil: 'load' });
  const ms = Date.now() - t0;
  await s.page.waitForTimeout(3000);
  const kb = Math.round(s.bytes() / 1024);
  await s.ctx.close();
  return { ms, kb };
}

const out = { site: SITE };
const a = [];
for (let i = 0; i < RUNS; i++) a.push(await signedOutProfileTap());
out.signedOutSignInBoxMs = med(a);
if (process.env.AW_EMAIL) {
  const b = [];
  for (let i = 0; i < RUNS; i++) b.push(await signedInDashboard());
  out.signedInDashboardMs = med(b);
}
const c = [];
for (let i = 0; i < RUNS; i++) c.push(await pageLoad('/?view=trending'));
out.nonHomePageLoadMs = med(c.map((x) => x.ms));
out.nonHomePageKB = med(c.map((x) => x.kb));
const d = await pageLoad('/');
out.homeKB = d.kb;
console.log(JSON.stringify(out));
await browser.close();
