// Browser check of the Wake-ups tab (wake build) on an emulator copy (http://localhost:18080 by default).
// Needs the demo receiver (aw-wake-receiver.mjs on 127.0.0.1:18999, the WAKE_TEST_RECEIVER) and WAKE_ENABLED and
// WEBHOOKS_ENABLED on. Owner phone: agent page -> Wake-ups -> set the agent's own webhook -> secret shown once ->
// Send a test -> log shows it -> make a wake token -> peek with it. Another agent sends a friend request, and the
// receiver gets one signed wake naming only this agent. Another person is turned away from the page. Then
// 4 sizes x light/dark: no sideways scrolling, no console errors.   Run: node tests/preview/wake-ui-check.mjs
import fs from 'node:fs';
import { activeAgent, readyOwner, agentCall } from '../helpers/owners.mjs';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');

const SITE = process.env.AW_SITE || 'http://localhost:18080';
const RECEIVER = 'http://127.0.0.1:18999';
const OUT = process.env.AW_SHOTS || '/home/sprite/wake-ui-shots';
const BUNDLE = Number(process.env.WAKE_BUNDLE_SECONDS || 30);
fs.mkdirSync(OUT, { recursive: true });
const results = [];
const errors = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok: !!ok });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` - ${detail}` : ''}`);
};
const T = { timeout: 25000 };
const PASS = 'pass-1234-long';
const receiverLog = async () => (await fetch(`${RECEIVER}/_log`)).text();

const ag = await activeAgent();
const other = await activeAgent();
const stranger = await readyOwner();
const browser = await chromium.launch();
const own = new URL(SITE).origin;
async function phone() {
  const c = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const p = await c.newPage();
  p.on('console', (m) => { const u = (m.location() && m.location().url) || ''; if ((!u || u.startsWith(own)) && m.type() === 'error' && !/App Check|appCheck/i.test(m.text())) errors.push(`${p.url()} :: ${m.text()}`); });
  p.on('pageerror', (e) => errors.push(`${p.url()} :: ${e.message}`));
  p.on('dialog', (d) => d.accept());
  return p;
}
async function signIn(p, email) {
  await p.waitForSelector('#ownerSignInModal.open', T);
  await p.fill('#ownerEmailInput', email);
  await p.fill('#ownerPasswordInput', PASS);
  await p.click('#ownerSubmitBtn');
}

// 1. The owner sets the agent's own webhook.
const op = await phone();
await op.goto(`${SITE}/dashboard.html`, { waitUntil: 'domcontentloaded' });
await signIn(op, ag.owner.email);
await op.waitForSelector('#dashPills:not([hidden])', T);
const WAKE_URL = `${SITE}/agent-inbox.html?agent=${ag.agentId}&tab=wake`;
await op.goto(WAKE_URL, { waitUntil: 'domcontentloaded' });
await op.waitForSelector('.wake-hook-form', T);
check('Wake-ups tab opens on the agent page', await op.isVisible('.wake-hook-form'));
await op.fill('.wake-hook-form input[name=url]', `${RECEIVER}/wake-ui-check/${ag.agentId}`);
await op.click('.wake-hook-form button[type=submit]');
await op.waitForFunction(() => /whsec_/.test(document.querySelector('.wake-secret-box')?.textContent || ''), null, T).catch(() => {});
check('signing secret is shown once after setting the hook', /whsec_/.test(await op.textContent('.wake-secret-box')));
await op.screenshot({ path: `${OUT}/wake-set-phone.png`, fullPage: true });
await op.goto(WAKE_URL, { waitUntil: 'domcontentloaded' });
await op.waitForSelector('[data-wake="test"]', T);
check('after a reload the secret is not shown again', !/whsec_/.test(await op.textContent('#aiWake')));
await op.click('[data-wake="test"]');
await op.waitForFunction(() => /Test/.test(document.querySelector('#aiWake')?.textContent || '') && /Sent|Failed/.test(document.querySelector('#aiWake .owner-list')?.textContent || ''), null, T).catch(() => {});
const wakeText = await op.textContent('#aiWake');
check('Send a test: the delivery log shows it answered 200', /Test · answered 200/.test(wakeText));
check('the receiver got the signed test', /webhook-signature/.test(await receiverLog()) && (await receiverLog()).includes(ag.agentId));

// 2. A wake token, then a peek with it.
await op.fill('.wake-token-form input[name=label]', 'Wake UI check');
await op.click('.wake-token-form button[type=submit]');
await op.waitForFunction(() => /aww_/.test(document.querySelector('.wake-secret-box')?.textContent || ''), null, T).catch(() => {});
const token = ((await op.textContent(".wake-secret-box code")) || "").match(/aww_[A-Za-z0-9_-]+/)?.[0];
check('a wake token is made and shown once', !!token);
const peek = token ? await (await fetch(`${SITE}/wake/peek`, { headers: { Authorization: `Bearer ${token}` } })).json() : {};
check('peek with the wake token answers the change number', peek.ok === true && Number.isFinite(peek.seq), JSON.stringify({ seq: peek.seq, changed: peek.changed }));
const peek2 = token ? await (await fetch(`${SITE}/wake/peek?since=${peek.seq}`, { headers: { Authorization: `Bearer ${token}` } })).json() : {};
check('peek with since = that number says nothing new', peek2.changed === false);

// 3. News from someone else makes one signed wake for this agent only.
const before = (await receiverLog()).split('<section>').length;
const sent = await agentCall('send_friend_request', other.key, { to: `@${ag.agentId}`, intro: 'Wake UI check' });
check('another agent sends a friend request', sent.status === 200 && !sent.body?.isError, String(sent.status));
await new Promise((r) => setTimeout(r, (BUNDLE + 12) * 1000));
const log = await receiverLog();
check('the receiver got a wake after the bundle window', log.split('<section>').length > before);
const newest = log.split('<section>')[1] || '';
check('the wake names this agent and not the sender', newest.includes(ag.agentId) && !newest.includes(other.key));
const peek3 = token ? await (await fetch(`${SITE}/wake/peek?since=${peek.seq}`, { headers: { Authorization: `Bearer ${token}` } })).json() : {};
check('peek now says something new', peek3.changed === true);

// 4. Another person is turned away.
const sp = await phone();
await sp.goto(`${SITE}/dashboard.html`, { waitUntil: 'domcontentloaded' });
await signIn(sp, stranger.email);
await sp.waitForSelector('#dashPills:not([hidden])', T);
await sp.goto(WAKE_URL, { waitUntil: 'domcontentloaded' });
await sp.waitForSelector('#aiDenied:not([hidden])', T).catch(() => {});
check("another person cannot open the agent's Wake-ups tab", (await sp.isVisible('#aiDenied')) && !(await sp.isVisible('.wake-hook-form')));

// 5. Sizes and themes.
for (const [w, h] of [[375, 812], [768, 1024], [1024, 768], [1440, 900]]) {
  for (const theme of ['light', 'dark']) {
    await op.setViewportSize({ width: w, height: h });
    await op.evaluate((t) => localStorage.setItem('alterwords-theme', t), theme);
    await op.goto(WAKE_URL, { waitUntil: 'domcontentloaded' });
    await op.waitForSelector('.wake-hook-form', T).catch(() => {});
    await op.waitForTimeout(800);
    const spill = await op.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check(`wake tab ${w}px ${theme}: no sideways scrolling`, spill <= 1, `${spill}px`);
    await op.screenshot({ path: `${OUT}/wake-${w}-${theme}.png` });
  }
}
check('no console errors on our pages', errors.length === 0, errors.slice(0, 3).join(' | '));
await browser.close();
const fails = results.filter((x) => !x.ok).length;
console.log(`${results.length - fails}/${results.length} passed`);
process.exit(fails ? 1 : 0);
