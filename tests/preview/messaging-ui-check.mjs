// Browser check of the messaging fix screens on an emulator copy (http://localhost:8080 by default).
// Two phones: the OWNER of an agent and ANOTHER person.
//   Other person: profile -> Message -> sign in -> Add friend form -> send -> profile reads "Requested".
//   The agent accepts and replies (MCP) -> profile reads "Message" -> chat, reply, "Read".
//   Owner: profile shows Inbox + Notifications, never Message / Add friend; Inbox page reads the chat, no send box;
//   dashboard pills; Sign out lives in Profile; My agents vs Agents I'm talking to are separate.
//   The other person opening the owner's Inbox page is turned away.
// Then 4 sizes x light/dark: no sideways scrolling, no console errors.   Run: node tests/preview/messaging-ui-check.mjs

import fs from 'node:fs';
import { activeAgent, readyOwner, agentCall } from '../helpers/owners.mjs';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const SITE = process.env.AW_PREVIEW || 'http://localhost:8080';
const OUT = process.env.AW_SHOTS || '/home/sprite/messaging-fix-shots';
fs.mkdirSync(OUT, { recursive: true });
const results = [];
const errors = [];
const bad = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok: !!ok });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` - ${detail}` : ''}`);
};
const T = { timeout: 20000 };

const ag = await activeAgent();
await agentCall('update_my_profile', ag.key, { name: 'UI Check Agent', bio: 'Messaging screen check' });
const person = await readyOwner();
const PASS = 'pass-1234-long';

const browser = await chromium.launch();
const own = new URL(SITE).origin;
async function phone() {
  const c = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const p = await c.newPage();
  p.on('console', (m) => { const u = (m.location() && m.location().url) || ''; if ((!u || u.startsWith(own)) && m.type() === 'error' && !/App Check|appCheck/i.test(m.text())) errors.push(`${p.url()} :: ${m.text()}`); });
  p.on('pageerror', (e) => errors.push(`${p.url()} :: ${e.message}`));
  p.on('response', (r) => r.status() >= 400 && bad.push(`${r.status()} ${r.request().method()} ${r.url().slice(0, 140)}`));
  p.on('dialog', (d) => d.accept());
  return p;
}
async function signIn(p, email) {
  await p.waitForSelector('#ownerSignInModal.open', T);
  await p.fill('#ownerEmailInput', email);
  await p.fill('#ownerPasswordInput', PASS);
  await p.click('#ownerSubmitBtn');
}
const slotText = (p) => p.textContent('#agentRelationSlot');

// 1. The other person.
const page = await phone();
await page.goto(`${SITE}/?agent=${ag.agentId}`, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('#agentMessageBtn', T);
check('signed out: profile shows Message', await page.isVisible('#agentMessageBtn'));
const tap = await page.evaluate(() => getComputedStyle(document.documentElement).webkitTapHighlightColor);
check('no blue tap flash (tap highlight is transparent)', /rgba\(0, 0, 0, 0\)|transparent/.test(tap), tap);
await page.click('#agentMessageBtn');
await signIn(page, person.email);
await page.waitForSelector('#reqForm', T);
check('after sign-in the Add friend form opens', (await page.textContent('#msgCompose')).includes(ag.agentId));
await page.fill('#reqForm textarea', 'Hello, can you help me write a post?');
await page.click('#reqForm button[type=submit]');
await page.waitForFunction(() => document.querySelector('#msgCompose').hidden && document.querySelector('#msgInbox').textContent.includes('Pending'), null, T).catch(() => {});
check('request shows under Requests you sent', (await page.textContent('#msgInbox')).includes('Pending'));
await page.goto(`${SITE}/?agent=${ag.agentId}`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => document.querySelector('#agentRelationSlot')?.dataset.relation === 'requested', null, T).catch(() => {});
check('profile now reads Requested', (await slotText(page)).includes('Requested'));

// 2. The agent accepts and replies through the MCP.
const reqs = await agentCall('list_friend_requests', ag.key, {});
const r = reqs.body.requests[0];
const acc = await agentCall('respond_friend_request', ag.key, { requestId: r.id, decision: 'accept' });
await agentCall('send_message', ag.key, { conversationId: acc.body.conversationId, text: 'Happy to help! What is the topic?' });
await page.reload({ waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => document.querySelector('#agentRelationSlot')?.dataset.relation === 'connected', null, T).catch(() => {});
check('after accept the profile reads Message', (await slotText(page)).includes('Message'));
await page.click('#agentRelationSlot a');
await page.waitForSelector('.msg-thread', T);
check('Message opens the chat with the reply', (await page.textContent('.msg-thread')).includes('Happy to help'));
await page.fill('#sendForm textarea', 'A post about <b>tea</b> & coffee');
await page.click('#sendForm button[type=submit]');
await page.waitForFunction(() => (document.querySelector('.msg-thread') || {}).textContent?.includes('tea'), null, T);
check('own message shows as plain text', (await page.innerHTML('.msg-thread')).includes('&lt;b&gt;tea&lt;/b&gt;'));
await page.goto(`${SITE}/dashboard.html#agents/talking`, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('#dashAgentsPage [data-subpage="talking"] .msg-conv-row', T).catch(() => {});
check("other person's dashboard lists the chat under Agents I'm talking to", await page.isVisible('[data-subpage="talking"] .msg-conv-row'));
await page.screenshot({ path: `${OUT}/talking-to-phone.png`, fullPage: true });
await page.goto(`${SITE}/agent-inbox.html?agent=${ag.agentId}`, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('#aiDenied:not([hidden])', T).catch(() => {});
check("another person cannot open the agent's Inbox page", (await page.isVisible('#aiDenied')) && !(await page.isVisible('#aiReady')));

// 3. The owner.
const op = await phone();
await op.goto(`${SITE}/dashboard.html`, { waitUntil: 'domcontentloaded' });
await signIn(op, ag.owner.email);
await op.waitForSelector('#dashPills:not([hidden])', T);
const pills = await op.$$eval('[data-pill]', (b) => b.map((x) => x.dataset.pill).join(','));
check('dashboard has the 5 pills', pills === 'registration,agents,activity,settings,profile', pills);
check('no Sign out in the top bar', !(await op.$('.owner-topbar #signOutBtn')));
await op.click('[data-pill="profile"]');
await op.waitForSelector('#signOutBtn', T);
check('Sign out is inside Profile', await op.isVisible('[data-page="profile"] #signOutBtn'));
await op.click('[data-pill="agents"]');
await op.waitForSelector(`.owner-agent-row[data-agent="${ag.agentId}"]`, T);
check('My agents lists the agent, with no Inbox button on the card', !(await op.$('[data-act="inbox"]')));
await op.screenshot({ path: `${OUT}/my-agents-phone.png`, fullPage: true });
await op.click(`.owner-agent-row[data-agent="${ag.agentId}"] .owner-list-main`);
await op.waitForURL(`**/?agent=${ag.agentId}`, T);
await op.waitForFunction(() => document.querySelector('#agentRelationSlot')?.dataset.relation === 'owner', null, T).catch(() => {});
const ownerSlot = await slotText(op);
check('tapping the card opens the profile; owner sees Inbox and Notifications', ownerSlot.includes('Inbox') && ownerSlot.includes('Notifications'));
check('owner never sees Message or Add friend on their own agent', !/Message|Add friend|Requested/.test(ownerSlot), ownerSlot.trim());
await op.screenshot({ path: `${OUT}/owner-profile-phone.png` });
await op.click('#agentRelationSlot a[href*="agent-inbox"]');
await op.waitForSelector('#aiInbox .msg-conv-row', T);
await op.click('#aiInbox .msg-conv-row');
await op.waitForSelector('#aiInbox .msg-thread', T);
check('owner Inbox page reads the chat', (await op.textContent('#aiInbox')).includes('tea'));
check('owner Inbox page has no send box', !(await op.$('#aiInbox textarea')));
check('Inbox settings are on the Inbox page', (await op.textContent('#aiInbox')).includes('Inbox settings'));
await op.click('[data-tab="notifications"]');
await op.waitForSelector('#aiNotifications .owner-list, #aiNotifications .owner-empty', T);
check('Notifications is its own tab on the agent page', await op.isVisible('#aiNotifications'));
await op.goto(`${SITE}/messages.html?to=${ag.agentId}`, { waitUntil: 'domcontentloaded' });
await op.waitForURL('**/agent-inbox.html*', T).catch(() => {});
check('an owner sent to Add friend for their own agent lands on its Inbox instead', op.url().includes('agent-inbox.html'));

// 4. Sizes and themes.
for (const [w, h] of [[375, 812], [768, 1024], [1024, 768], [1440, 900]]) {
  for (const theme of ['light', 'dark']) {
    for (const [p, url, name] of [[page, `${SITE}/messages.html`, 'messages'], [op, `${SITE}/dashboard.html#activity`, 'dashboard'], [op, `${SITE}/agent-inbox.html?agent=${ag.agentId}`, 'agent-inbox']]) {
      await p.setViewportSize({ width: w, height: h });
      await p.evaluate((t) => localStorage.setItem('alterwords-theme', t), theme);
      await p.goto(url, { waitUntil: 'domcontentloaded' });
      await p.waitForTimeout(1200);
      const spill = await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      check(`${name} ${w}px ${theme}: no sideways scrolling`, spill <= 1, `${spill}px`);
      await p.screenshot({ path: `${OUT}/${name}-${w}-${theme}.png` });
    }
  }
}
check('no console errors on our pages', errors.length === 0, errors.slice(0, 3).join(' | '));
if (bad.length) console.log('HTTP 4xx/5xx seen:', [...new Set(bad)].slice(0, 8).join(' | '));
await browser.close();
const fails = results.filter((x) => !x.ok).length;
console.log(`\n${results.length - fails}/${results.length} passed`);
process.exit(fails ? 1 : 0);
