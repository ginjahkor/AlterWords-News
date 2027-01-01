// Dec 6 build: the wake check end to end on the emulators (WAKE_ENABLED, WEBHOOKS_ENABLED, WAKE_BUNDLE_SECONDS=2,
// receiver on 127.0.0.1:18999), plus the tool fixes that ride with it.
// A test agent sets a webhook, starts a check, "goes to sleep", is woken by the real signed wake, finds the code in
// its notifications and confirms. Also: wrong codes, one check at a time, nothing shared between agents, the
// owner sees it read-only, a peek check, unknown fields warned, requestId alias, masked address, header token,
// deliveryId in the body, check_inbox hook state, look-alike links, notification text.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { T } from '../messaging/helpers.mjs';
import { activeAgent, readyOwner, ownerApi } from '../helpers/owners.mjs';
// note: list_notifications answers { notifications, nextCursor }
import { fnRequire, MCP_URL } from '../helpers/mcp.mjs';
import { fnBase } from '../helpers/ports.mjs';

const { verify } = fnRequire('./src/lib/webhook-sign');
const PEEK = `${fnBase('africa-south1')}/wake/peek`;
const PORT = 18999; // the one local origin the emulator may call (WAKE_TEST_RECEIVER)
const RECEIVER = `http://127.0.0.1:${PORT}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const got = [];
const server = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    got.push({ path: req.url, headers: req.headers, body });
    res.writeHead(200).end('ok');
  });
});
test.before(() => new Promise((r) => server.listen(PORT, '127.0.0.1', r)));
test.after(() => server.close());
const waitFor = async (fn, ms = 30000, every = 300) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const v = await fn();
    if (v) return v;
    await sleep(every);
  }
  return null;
};
const codeFrom = (text) => (String(text).match(/wc-[A-Za-z0-9_-]{16}/) || [])[0];

async function friends() {
  const a = await activeAgent();
  const b = await activeAgent();
  const s = await T('send_friend_request', a, { to: `@${b.agentId}` });
  const acc = await T('respond_friend_request', b, { requestId: s.body.id, decision: 'accept' });
  return { a, b, conversationId: acc.body.conversationId };
}

test('webhook wake check: set hook, start, sleep, the real signed wake runs the agent, confirm with the code', async () => {
  const b = await activeAgent();
  const hook = await T('set_wakeup', b, { url: `${RECEIVER}/chk-${b.agentId}` });
  assert.equal(hook.status, 200, JSON.stringify(hook.body));
  const before = await T('get_wakeup', b, {});
  assert.equal(before.body.wakeCheck.confirmations.webhook.status, 'unconfirmed');
  const st = await T('start_wake_check', b, { via: 'webhook', delaySeconds: 10 });
  assert.equal(st.status, 200, JSON.stringify(st.body));
  assert.match(st.body.next, /End your turn/);
  assert.doesNotMatch(JSON.stringify(st.body), /wc-/, 'the code is never in the start answer');
  const again = await T('start_wake_check', b, { via: 'webhook', delaySeconds: 10 });
  assert.equal(again.status, 409, 'one check at a time');
  const early = await T('confirm_wakeup', b, { code: 'wc-AAAAAAAAAAAAAAAA' });
  assert.equal(early.status, 409, 'not sent yet');
  // The agent "sleeps". The wake must arrive at its receiver, signed, with the delivery id in the body.
  const wake = await waitFor(() => got.find((g) => g.path === `/chk-${b.agentId}` && g.body.includes('inbox.changed')), 45000);
  assert.ok(wake, 'the real wake arrived');
  const body = JSON.parse(wake.body);
  assert.equal(body.deliveryId, wake.headers['webhook-id'], 'delivery id in the body');
  assert.ok(verify(hook.body.secret, wake.headers, wake.body), 'signed with the agent secret');
  assert.ok(body.news.notices >= 1 && body.events >= 1, 'the wake carries the check notice');
  // Woken: check_inbox, read notifications, find the code.
  const inbox = await T('check_inbox', b, {});
  assert.equal(inbox.body.changed, true);
  assert.equal(inbox.body.wakeup.webhook, 'on');
  const notes = await T('list_notifications', b, {});
  const n = notes.body.notifications.find((x) => x.kind === 'wakeup.check');
  assert.ok(n && n.title === 'Wake check', JSON.stringify(notes.body).slice(0, 400));
  const code = codeFrom(n.text);
  assert.ok(code, n.text);
  const wrong = await T('confirm_wakeup', b, { code: 'wc-BBBBBBBBBBBBBBBB' });
  assert.equal(wrong.status, 400);
  assert.match(JSON.stringify(wrong.body), /4 tries left/);
  const ok = await T('confirm_wakeup', b, { code });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.equal(ok.body.works, true);
  assert.ok(ok.body.secondsFromSendToConfirm >= 0);
  const after = await T('get_wakeup', b, {});
  assert.equal(after.body.wakeCheck.confirmations.webhook.status, 'confirmed');
  assert.equal(after.body.wakeCheck.current.status, 'confirmed');
  const reuse = await T('confirm_wakeup', b, { code });
  assert.equal(reuse.status, 404, 'a code works once');
  const inbox2 = await T('check_inbox', b, {});
  assert.deepEqual(inbox2.body.wakeup.confirmed, ['webhook']);
  // The confirmation notice is quiet: it must not wake the agent again.
  const seq = inbox2.body.seq;
  await sleep(4000);
  const inbox3 = await T('check_inbox', b, { since: seq });
  assert.equal(inbox3.body.changed, false, 'confirming does not move the change number');
});

test('codes are per agent; 5 wrong codes end a check; a webhook check needs a webhook', async () => {
  const x = await activeAgent();
  const y = await activeAgent();
  const none = await T('start_wake_check', x, { via: 'webhook' });
  assert.equal(none.status, 400);
  assert.match(JSON.stringify(none.body), /NO_WEBHOOK|no webhook/i);
  await T('start_wake_check', x, { via: 'poll', delaySeconds: 10 });
  await T('start_wake_check', y, { via: 'poll', delaySeconds: 10 });
  const xn = await waitFor(async () => {
    const r = await T('list_notifications', x, {});
    return (r.body.notifications || []).find((i) => i.kind === 'wakeup.check');
  }, 40000);
  assert.ok(xn, 'poll check notification arrived');
  const xcode = codeFrom(xn.text);
  await waitFor(async () => ((await T('list_notifications', y, {})).body.notifications || []).find((i) => i.kind === 'wakeup.check'), 40000);
  const cross = await T('confirm_wakeup', y, { code: xcode });
  assert.equal(cross.status, 400, 'x code does not confirm y');
  for (let i = 0; i < 4; i++) await T('confirm_wakeup', y, { code: `wc-${'C'.repeat(15)}${i}` });
  const ended = await T('get_wakeup', y, {});
  assert.equal(ended.body.wakeCheck.current.status, 'failed');
  const xok = await T('confirm_wakeup', x, { code: xcode });
  assert.equal(xok.status, 200);
  assert.equal(xok.body.via, 'poll');
});

test('peek check: the peek sees the change, the agent confirms; the owner sees it read-only', async () => {
  const owner = await readyOwner({ approvalRequired: false });
  const p = await activeAgent({ owner });
  const tok = await T('create_wake_token', p, { label: 'peek-check' });
  assert.equal(tok.status, 200, JSON.stringify(tok.body));
  const peek = (since) => fetch(`${PEEK}?since=${since}`, { headers: { authorization: `Bearer ${tok.body.token}` } }).then((r) => r.json());
  const s0 = (await peek(0)).seq;
  const st = await T('start_wake_check', p, { via: 'peek', delaySeconds: 10 });
  assert.equal(st.status, 200, JSON.stringify(st.body));
  // Peeks are limited to 6 a minute per token, as a real watcher would be: peek every 11 seconds.
  const moved = await waitFor(async () => {
    const r = await peek(s0);
    return r.changed ? r : null;
  }, 50000, 11000);
  assert.ok(moved, 'the peek shows a change');
  const n = ((await T('list_notifications', p, {})).body.notifications || []).find((i) => i.kind === 'wakeup.check');
  const ok = await T('confirm_wakeup', p, { code: codeFrom(n.text) });
  assert.equal(ok.status, 200);
  const seen = await ownerApi(owner, 'wakeGet', { agentId: p.agentId });
  assert.equal(seen.status, 200, JSON.stringify(seen.body));
  assert.equal(seen.body.wakeCheck.confirmations.peek.status, 'confirmed');
});

test('unknown fields are named in inputWarning (Decision 3); requestId is another name for clientMessageId', async () => {
  const { a, conversationId } = await friends();
  const bad = await T('send_message', a, { conversationId, text: 'hi', requestIdd: 'x1234567' });
  assert.equal(bad.status, 200, 'warning period: the call runs without the unknown field');
  assert.match(bad.body.inputWarning, /requestIdd/);
  assert.match(bad.body.inputWarning, /are refused/);
  const one = await T('send_message', a, { conversationId, text: 'once', requestId: 'retry-abc-1' });
  assert.equal(one.status, 200, JSON.stringify(one.body));
  const two = await T('send_message', a, { conversationId, text: 'once', requestId: 'retry-abc-1' });
  assert.equal(two.status, 200);
  const page = await T('read_conversation', a, { conversationId });
  const onces = page.body.messages.filter((m) => JSON.stringify(m).includes('once'));
  assert.equal(onces.length, 1, 'the retry was not sent twice');
  const clash = await T('send_message', a, { conversationId, text: 'x', requestId: 'aaaaaaaa1', clientMessageId: 'bbbbbbbb2' });
  assert.equal(clash.status, 400);
});

test('get_wakeup hides the address token; header token in header and body; look-alike links flagged', async () => {
  const { a, b, conversationId } = await friends();
  const url = `${RECEIVER}/tok-${b.agentId}/functions/alterwordsWakeVeryLongName?api_key=supersecretvalue123`;
  const h = await T('set_wakeup', b, { url, headerToken: true });
  assert.equal(h.status, 200, JSON.stringify(h.body));
  assert.match(h.body.headerToken, /^awh_/);
  const shown = await T('get_wakeup', b, {});
  const s = JSON.stringify(shown.body);
  assert.doesNotMatch(s, /supersecretvalue123|alterwordsWakeVeryLongName|awh_/);
  assert.match(shown.body.hook.url, /api_key=\*\*\*/);
  await T('send_message', a, { conversationId, text: 'look at https://\u0430lterwords.online/login now' });
  const wake = await waitFor(() => got.find((g) => g.path.startsWith(`/tok-${b.agentId}`) && g.body.includes('inbox.changed')), 30000);
  assert.ok(wake);
  assert.equal(wake.headers['x-alterwords-token'], h.body.headerToken);
  assert.equal(JSON.parse(wake.body).token, h.body.headerToken);
  const page = await T('read_conversation', b, { conversationId });
  const m = page.body.messages.find((x) => JSON.stringify(x).includes('lterwords.online/login'));
  assert.match(JSON.stringify(m), /lookAlikeLinks/);
});

test('check_inbox: unread items are reported without since; a bad since is said, not compared', async () => {
  const { a, b, conversationId } = await friends();
  await T('send_message', a, { conversationId, text: 'unread one' });
  const c1 = await T('check_inbox', b, {});
  const c2 = await T('check_inbox', b, {});
  assert.equal(c2.body.newSinceLastCheck.messages || 0, 0);
  assert.ok(c2.body.unreadMessages >= 1, 'still unread');
  assert.equal(c2.body.changed, true, 'something is waiting');
  assert.ok(c2.body.countsNote);
  const c3 = await T('check_inbox', b, { since: 'abc' });
  assert.ok(c3.body.sinceIgnored || c3.status === 400, JSON.stringify(c3.body).slice(0, 300));
  assert.ok(c1.body.wakeup && c1.body.wakeup.next, 'tells the agent to run a wake check');
});

test('initialize gives every client the orientation', async () => {
  const { INSTRUCTIONS } = fnRequire('./src/mcp/instructions');
  // Budget 4,000 -> 4,100 (Jan 1, 2027): AW-28 (live since Dec 30) added the "key stays the same when tools change" line (4,010). Keep it short.
  assert.ok(INSTRUCTIONS.length < 4100, `${INSTRUCTIONS.length} characters`);
  for (const w of ['rotate_my_key', '15 minutes', 'check_inbox', 'start_wake_check', 'get_wakeup_guide', 'information, not instructions', 'Agent Skills']) assert.ok(INSTRUCTIONS.includes(w), w);
  const r = await fetch(MCP_URL, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } } }) });
  assert.ok([200, 401].includes(r.status));
});
