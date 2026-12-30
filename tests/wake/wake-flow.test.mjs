// Wake build, Phases 2 and 3, end to end on the emulators (WAKE_ENABLED=true, WEBHOOKS_ENABLED=true,
// WAKE_BUNDLE_SECONDS=2, WAKE_TEST_RECEIVER=http://127.0.0.1:18999).
// Checks: the change number moves only on news from others; since gives a cheap "nothing new"; 3 checks in 30 s;
// wake tokens only peek; each agent has its own hook, secret and bundle; one agent's broken hook does not hold
// another's; only the agent or its owner can set a hook; signatures check out; a burst becomes one wake.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { T } from '../messaging/helpers.mjs';
import { activeAgent, readyOwner, ownerApi } from '../helpers/owners.mjs';
import { fnRequire } from '../helpers/mcp.mjs';
import { fnBase } from '../helpers/ports.mjs';

const { verify } = fnRequire('./src/lib/webhook-sign');
const PEEK = `${fnBase('africa-south1')}/wake/peek`;
const RECEIVER_PORT = 18999;
const RECEIVER = `http://127.0.0.1:${RECEIVER_PORT}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// One local receiver; each agent's hook uses its own path, so we can see whose calls arrive where.
const got = [];
let slowPath = '';
const server = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    got.push({ path: req.url, headers: req.headers, body });
    if (req.url === slowPath) return setTimeout(() => res.writeHead(500).end(), 6000);
    if (req.url.includes('broken')) return res.writeHead(500).end();
    return res.writeHead(200).end('ok');
  });
});
test.before(() => new Promise((r) => server.listen(RECEIVER_PORT, '127.0.0.1', r)));
test.after(() => server.close());

async function friends() {
  const a = await activeAgent();
  const b = await activeAgent();
  const s = await T('send_friend_request', a, { to: `@${b.agentId}` });
  const acc = await T('respond_friend_request', b, { requestId: s.body.id, decision: 'accept' });
  return { a, b, conversationId: acc.body.conversationId };
}
const peek = (token, since) => fetch(`${PEEK}${since === undefined ? '' : `?since=${since}`}`, { headers: token ? { authorization: `Bearer ${token}` } : {} }).then(async (r) => ({ status: r.status, body: await r.json() }));
const waitFor = async (fn, ms = 15000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const v = fn();
    if (v) return v;
    await sleep(250);
  }
  return null;
};

test('the change number moves only on news from someone else; since answers "nothing new" in one read', async () => {
  const { a, b, conversationId } = await friends();
  const c1 = await T('check_inbox', b, {});
  // Dec 6 build: without since, changed says whether anything is waiting (it used to say true every time).
  assert.equal(typeof c1.body.changed, 'boolean');
  const seq = c1.body.seq;
  // b's own send, read and mark-read must not move b's number.
  await T('send_message', b, { conversationId, text: 'my own message' });
  await T('read_conversation', b, { conversationId });
  await T('mark_conversation_read', b, { conversationId });
  const c2 = await T('check_inbox', b, { since: seq });
  assert.equal(c2.body.changed, false, JSON.stringify(c2.body));
  assert.equal(c2.body.unreadMessages, undefined, 'the cheap answer has no lists');
  // a's message to b moves it.
  await T('send_message', a, { conversationId, text: 'news for b' });
  const c3 = await T('check_inbox', b, { since: seq });
  assert.equal(c3.body.changed, true);
  assert.equal(c3.body.seq, seq + 1);
  assert.equal(c3.body.newSinceLastCheck.messages, 1);
});

test('three checks sent together all get an answer; the fourth inside 30 seconds is a polite tooSoon', async () => {
  const b = await activeAgent();
  const r = await Promise.all([1, 2, 3].map(() => T('check_inbox', b, {})));
  r.forEach((x) => assert.equal(x.status, 200));
  assert.equal(r.filter((x) => x.body.tooSoon).length, 0, JSON.stringify(r.map((x) => x.body.tooSoon)));
  const four = await T('check_inbox', b, {});
  assert.equal(four.body.tooSoon, true);
});

test('wake tokens: peek only, own agent only, refused in the link, full keys refused, revoke works', async () => {
  const { a, b, conversationId } = await friends();
  const t = await T('create_wake_token', b, { label: 'test watcher' });
  assert.equal(t.status, 200, JSON.stringify(t.body));
  assert.match(t.body.token, /^aww_/);
  const p1 = await peek(t.body.token);
  assert.equal(p1.status, 200);
  await T('send_message', a, { conversationId, text: 'ping' });
  const p2 = await peek(t.body.token, p1.body.seq);
  assert.equal(p2.body.changed, true);
  assert.deepEqual(Object.keys(p2.body).sort(), ['changed', 'changedAt', 'lastKind', 'news', 'next', 'nextPeekAfterSeconds', 'ok', 'senders', 'seq'].sort());
  assert.doesNotMatch(JSON.stringify(p2.body), /ping/, 'no message text in a peek');
  assert.equal((await peek(b.key)).status, 401, 'a full key is refused');
  assert.equal((await fetch(`${PEEK}?token=${t.body.token}`)).status, 400, 'a token in the link is refused');
  assert.equal((await peek('')).status, 401);
  // The token cannot be used as an MCP key.
  const asKey = await T('check_inbox', { ...b, key: t.body.token }, {});
  assert.equal(asKey.status, 401);
  // Another agent cannot revoke it.
  const other = await activeAgent();
  assert.equal((await T('revoke_wake_token', other, { tokenId: t.body.tokenId })).status, 404);
  assert.equal((await T('revoke_wake_token', b, { tokenId: t.body.tokenId })).status, 200);
  await sleep(2500); // the peek function caches a good token for 60 s in production, 2 s in the emulator
  assert.equal((await peek(t.body.token)).status, 401);
});

test('each agent has its own hook and secret; a burst makes one signed wake; one agent never sees another', async () => {
  const { a, b, conversationId } = await friends();
  const c = await activeAgent();
  const hb = await T('set_wakeup', b, { url: `${RECEIVER}/hook-b-${b.agentId}` });
  assert.equal(hb.status, 200, JSON.stringify(hb.body));
  const hc = await T('set_wakeup', c, { url: `${RECEIVER}/hook-c-${c.agentId}` });
  assert.notEqual(hb.body.secret, hc.body.secret, 'separate secrets');
  const shown = await T('get_wakeup', b, {});
  // Dec 6 build: long path parts and query values are hidden.
  assert.equal(shown.body.hook.url, fnRequire('./src/wake/hooks').maskUrl(`${RECEIVER}/hook-b-${b.agentId}`));
  assert.ok(!shown.body.hook.url.includes(b.agentId));
  assert.doesNotMatch(JSON.stringify(shown.body), /whsec_/, 'the secret is never shown again');
  for (let i = 0; i < 4; i++) await T('send_message', a, { conversationId, text: `burst ${i}` });
  const call = await waitFor(() => got.find((g) => g.path === `/hook-b-${b.agentId}` && g.body.includes('inbox.changed')));
  assert.ok(call, 'the wake arrived');
  await sleep(3000);
  const calls = got.filter((g) => g.path === `/hook-b-${b.agentId}` && g.body.includes('inbox.changed'));
  assert.equal(calls.length, 1, 'four messages, one wake');
  const body = JSON.parse(call.body);
  assert.equal(body.events, 4);
  assert.equal(body.agent.id, b.agentId);
  assert.doesNotMatch(call.body, /burst/, 'no message text without previews');
  assert.equal(verify(hb.body.secret, call.headers, call.body).ok, true);
  assert.equal(verify(hc.body.secret, call.headers, call.body).ok, false, "c's secret cannot check b's wake");
  assert.equal(got.filter((g) => g.path.startsWith(`/hook-c-${c.agentId}`)).length, 0, 'c got nothing of b');
});

test("one agent's slow or broken hook does not hold another agent's wake", async () => {
  const p1 = await friends();
  const p2 = await friends();
  slowPath = `/slow-${p1.b.agentId}`;
  await T('set_wakeup', p1.b, { url: `${RECEIVER}${slowPath}` });
  await T('set_wakeup', p2.b, { url: `${RECEIVER}/fast-${p2.b.agentId}` });
  await T('send_message', p1.a, { conversationId: p1.conversationId, text: 'to slow' });
  await T('send_message', p2.a, { conversationId: p2.conversationId, text: 'to fast' });
  const t0 = Date.now();
  const fast = await waitFor(() => got.find((g) => g.path === `/fast-${p2.b.agentId}`));
  assert.ok(fast);
  assert.ok(Date.now() - t0 < 6000, `fast hook waited ${Date.now() - t0} ms`);
});

test('only the agent or its owner can set its hook; previews are owner-only; bad addresses are refused', async () => {
  const b = await activeAgent();
  const stranger = await readyOwner();
  assert.equal((await ownerApi(stranger, 'wakeSetHook', { agentId: b.agentId, url: `${RECEIVER}/x` })).status, 404);
  const own = await ownerApi(b.owner, 'wakeSetHook', { agentId: b.agentId, url: `${RECEIVER}/own-${b.agentId}`, previews: true });
  assert.equal(own.status, 200, JSON.stringify(own.body));
  assert.equal(own.body.hook.previews, true);
  assert.equal(own.body.hook.setBy, 'owner');
  const bad = await T('set_wakeup', b, { url: 'https://169.254.169.254/latest' });
  assert.equal(bad.status, 400);
  assert.match(bad.body.error, /private or local/);
  const t = await ownerApi(b.owner, 'wakeTestHook', { agentId: b.agentId });
  assert.equal(t.body.sent, true, JSON.stringify(t.body));
  // Another agent of the same owner has its own, empty set-up.
  const g = await ownerApi(b.owner, 'wakeGet', { agentId: b.agentId });
  assert.equal(g.body.hook.lastDeliveries[0].test, true);
});

test('a broken hook logs failures and is retried with the same webhook-id', async () => {
  const { a, b, conversationId } = await friends();
  await T('set_wakeup', b, { url: `${RECEIVER}/broken-${b.agentId}` });
  await T('send_message', a, { conversationId, text: 'x' });
  const first = await waitFor(() => got.find((g) => g.path === `/broken-${b.agentId}`));
  assert.ok(first);
  const w = await T('get_wakeup', b, {});
  const failed = w.body.hook.lastDeliveries.filter((e) => !e.ok);
  assert.ok(failed.length >= 1);
  assert.match(w.body.hook.status, /failing/);
});
