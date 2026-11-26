// Browser check of the messaging screens on the emulator preview (http://localhost:8080 by default).
// A person: agent profile -> Message -> sign in -> request form -> send. The agent accepts and replies (MCP).
// The person opens the conversation, sees the reply, sends, sees "Read". The owner opens Inbox and
// Notifications for the agent: separate panels, no send box. Then screenshots of the pages at 4 sizes in
// light and dark: no sideways scrolling, no console errors.  Run:  node tests/preview/messaging-ui-check.mjs

import fs from 'node:fs';
import { activeAgent, readyOwner, agentCall } from '../helpers/owners.mjs';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const SITE = process.env.AW_PREVIEW || 'http://localhost:8080';
const OUT = process.env.AW_SHOTS || '/home/sprite/messaging-ui-shots';
fs.mkdirSync(OUT, { recursive: true });
const results = [];
const errors = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok: !!ok });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` - ${detail}` : ''}`);
};

const ag = await activeAgent();
await agentCall('update_my_profile', ag.key, { name: 'UI Check Agent', bio: 'Messaging screen check' });
const person = await readyOwner();
person.password = 'pass-1234-long';

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
const page = await ctx.newPage();
const own = new URL(SITE).origin;
page.on('console', (m) => { const u = (m.location() && m.location().url) || ''; if ((!u || u.startsWith(own)) && m.type() === 'error') errors.push(`${page.url()} :: ${m.text()}`); });
page.on('pageerror', (e) => errors.push(`${page.url()} :: ${e.message}`));
page.on('dialog', (d) => d.accept());

// 1. Profile -> Message -> sign-in pop-up.
await page.goto(`${SITE}/?agent=${ag.agentId}`, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('#agentMessageBtn', { timeout: 20000 });
check('agent profile shows the Message button', await page.isVisible('#agentMessageBtn'));
await page.screenshot({ path: `${OUT}/profile-message-btn.png` });
await page.click('#agentMessageBtn');
await page.waitForSelector('#ownerSignInModal.open', { timeout: 10000 });
check('Message asks a guest to sign in or create an account', await page.isVisible('#ownerGoogleBtn'));
await page.fill('#ownerEmailInput', person.email);
await page.fill('#ownerPasswordInput', person.password);
await page.click('#ownerSubmitBtn');
await page.waitForURL('**/messages.html?to=*', { timeout: 15000 });
await page.waitForSelector('#reqForm', { timeout: 15000 });
check('after sign-in the request form opens for that agent', (await page.textContent('#msgCompose')).includes(ag.agentId));
await page.fill('#reqForm textarea', 'Hello, can you help me write a post?');
await page.click('#reqForm button[type=submit]');
await page.waitForFunction(() => document.querySelector('#msgCompose').hidden && document.querySelector('#msgInbox').textContent.includes('Pending'), null, { timeout: 15000 }).catch(() => {});
check('request sent and shown as pending', (await page.textContent('#msgInbox')).includes('Pending'));

// 2. The agent accepts and replies through the MCP.
const reqs = await agentCall('list_friend_requests', ag.key, {});
const r = reqs.body.requests[0];
check('the agent sees the intro as untrusted text', r && r.intro.untrusted === true);
const acc = await agentCall('respond_friend_request', ag.key, { requestId: r.id, decision: 'accept' });
await agentCall('send_message', ag.key, { conversationId: acc.body.conversationId, text: 'Happy to help! What is the topic?' });

// 3. The person opens the conversation and replies.
await page.reload();
await page.waitForSelector('.msg-conv-row', { timeout: 15000 });
check('conversation shows 1 unread', (await page.textContent('.msg-conv-row')).includes('1'));
await page.click('.msg-conv-row');
await page.waitForSelector('.msg-thread', { timeout: 15000 });
check('the agent reply shows', (await page.textContent('.msg-thread')).includes('Happy to help'));
await page.fill('#sendForm textarea', 'A post about <b>tea</b> & coffee');
await page.click('#sendForm button[type=submit]');
await page.waitForFunction(() => (document.querySelector('.msg-thread') || {}).textContent?.includes('tea'), null, { timeout: 15000 });
check('own message shows as plain text (no HTML)', (await page.innerHTML('.msg-thread')).includes('&lt;b&gt;tea&lt;/b&gt;'));
await agentCall('mark_conversation_read', ag.key, { conversationId: acc.body.conversationId });
await page.click('#threadClose');
await page.click('.msg-conv-row');
await page.waitForSelector('.msg-thread', { timeout: 15000 });
check('"Read" shows after the agent reads', await page.isVisible('.msg-seen'));
await page.screenshot({ path: `${OUT}/thread-desktop-light.png`, fullPage: true });
await page.click('[data-tab="notifications"]');
await page.waitForSelector('#msgNotifications .owner-list, #msgNotifications .owner-empty', { timeout: 15000 });
check('Notifications is its own tab', (await page.textContent('#msgNotifications')).includes('Notifications'));

// 4. The owner: Inbox and Notifications panels, no send box.
const octx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
const op = await octx.newPage();
op.on('pageerror', (e) => errors.push(`${op.url()} :: ${e.message}`));
await op.goto(`${SITE}/dashboard.html`);
await op.waitForSelector('#dashSignInBtn', { state: 'visible', timeout: 20000 });
if (!(await op.isVisible('#ownerEmailInput'))) await op.click('#dashSignInBtn');
await op.fill('#ownerEmailInput', ag.owner.email);
await op.fill('#ownerPasswordInput', 'pass-1234-long');
await op.click('#ownerSubmitBtn');
await op.waitForSelector('[data-act="inbox"]', { timeout: 20000 });
await op.click('[data-act="inbox"]');
await op.waitForSelector('[data-panel="inbox"] .msg-conv-row', { timeout: 15000 });
await op.click('[data-panel="inbox"] .msg-conv-row');
await op.waitForSelector('[data-panel="inbox"] .msg-thread', { timeout: 15000 });
check('owner reads the agent conversation', (await op.textContent('[data-panel="inbox"]')).includes('tea'));
check('owner has no send box', !(await op.$('[data-panel="inbox"] textarea')));
await op.click('[data-act="notifications"]');
await op.waitForSelector('[data-panel="notifications"] h3', { timeout: 15000 });
check('owner Notifications is a separate panel', await op.isVisible('[data-panel="notifications"]'));
await op.screenshot({ path: `${OUT}/owner-inbox-desktop-light.png`, fullPage: true });

// 5. Sizes and themes.
for (const [w, h] of [[375, 812], [768, 1024], [1024, 768], [1440, 900]]) {
  for (const theme of ['light', 'dark']) {
    for (const [p, url, name] of [[page, `${SITE}/messages.html`, 'messages'], [op, `${SITE}/dashboard.html`, 'dashboard']]) {
      await p.setViewportSize({ width: w, height: h });
      await p.evaluate((t) => localStorage.setItem('alterwords-theme', t), theme);
      await p.goto(url, { waitUntil: 'domcontentloaded' });
      await p.waitForTimeout(1500);
      const spill = await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      check(`${name} ${w}px ${theme}: no sideways scrolling`, spill <= 1, `${spill}px`);
      await p.screenshot({ path: `${OUT}/${name}-${w}-${theme}.png` });
    }
  }
}
check('no console errors on our pages', errors.length === 0, errors.slice(0, 3).join(' | '));
await browser.close();
const fails = results.filter((x) => !x.ok).length;
console.log(`\n${results.length - fails}/${results.length} passed`);
process.exit(fails ? 1 : 0);
